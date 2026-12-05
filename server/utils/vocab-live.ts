import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { and, asc, desc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm'
import { classGroups, classMembers, grammarPlays, grammarTopics, vocabCards, vocabDecks, vocabLiveGames } from '../database/schema'
import {
  LIVE_CONFIG_IN_GAME,
  TEAM_PALETTE,
  buildLiveQuestion,
  distributeRelayOptions,
  isDoubleQuestion,
  localMeaningOf,
  normalizeLiveConfig,
  scoreLiveAnswer,
  shuffleList,
  summarizeHardestWords,
  teamsForSize,
  type LiveCardSource,
  type LiveQuestion,
  type LiveWordStat,
  type VocabLiveConfig
} from '../../shared/utils/vocab-live'
import { grammarLiveChoices, grammarLiveSeconds, type GrammarLiveView, type LiveSource } from '../../shared/utils/live-grammar'
import type { LmsQuestionGrade, LmsQuestionType } from '../../shared/utils/lms'
import { isLiveAvatar, randomLiveAvatar } from '../../shared/utils/live-avatars'
import { grammarAnswerLines, grammarLiveTopic, type GrammarLiveSource } from './live-grammar'

/**
 * Live classroom games: Classic (each for themselves), Team Battle (team averages) and Relay (teams
 * race; each phone holds some answers and only one holds the right one). A game is played from a
 * vocabulary deck, or (Classic and Team Battle) from a grammar topic: then every question of its games
 * is asked in turn and marked like practice (server/utils/live-grammar.ts).
 *
 * A room lives in memory while it runs and is saved to its `vocab_live_games` row as it goes (the
 * `state` column), so a server restart picks the game up where it was: the next request for its PIN
 * restores it and re-arms its timers. Phones and the host screen follow it over SSE.
 *
 * One timer drives the pacing: each phase may have a deadline (countdown, question, answer shown,
 * leaderboard, a timed relay race); when it passes, the game moves on by itself. A host can pause,
 * add time, skip ahead, lock the door, and build the teams by hand.
 */

export interface LiveStream {
  push: (message: string) => Promise<void>
}

export type LivePhase = 'LOBBY' | 'COUNTDOWN' | 'QUESTION' | 'REVEAL' | 'LEADERBOARD' | 'RELAY_RACING' | 'FINISHED'

interface LivePlayer {
  id: string
  token: string
  userId: string | null
  name: string
  avatarUrl: string | null
  /** The emoji avatar picked when joining (shared/utils/live-avatars.ts). */
  avatar: string | null
  teamId: string | null
  score: number
  streak: number
  bestStreak: number
  correct: number
  wrong: number
  xpAwarded: number
  joinedAt: number
  /** Each card answered, for the class's vocabulary progress. */
  answers: { cardId: string, correct: boolean }[]
  /** Rank before the question in play, to show who moved up. */
  lastRank: number | null
}

interface LiveTeam {
  id: string
  name: string
  emoji: string
  color: string
}

interface RoundAnswer {
  optionIndex: number
  correct: boolean
  points: number
  elapsedMs: number
  /** Grammar: what was sent, and its mark. */
  answer?: unknown
  grade?: LmsQuestionGrade
}

/** A grammar question in a game's running order. */
interface GrammarLiveQuestion {
  index: number
  source: GrammarLiveSource
  seconds: number
}

interface RelayTeamState {
  id: string
  memberIds: string[]
  score: number
  streak: number
  bestStreak: number
  mistakes: number
  roundId: number
  question: LiveQuestion | null
  playerOptions: Record<string, string[]>
  /** Who holds the right answer this round. */
  holderId: string | null
  lastEvent: { type: 'correct' | 'wrong', byName: string, answer: string, correctText: string, at: number } | null
  waitingNext: boolean
}

interface WordTally {
  cardId: string
  term: string
  translation: string
  correct: number
  wrong: number
}

interface LiveRoom {
  gameId: string
  pin: string
  source: LiveSource
  /** The deck (vocabulary) or the topic (grammar): one of the two. */
  deckId: string | null
  grammarTopicId: string | null
  /** The deck's or the topic's title. */
  deckTitle: string
  hostId: string
  groupName: string | null
  config: VocabLiveConfig
  cards: LiveCardSource[]
  /** Grammar: the topic's questions with their keys, and those asked in this game. */
  grammarPool: GrammarLiveSource[]
  grammarQuestions: GrammarLiveQuestion[]
  phase: LivePhase
  players: Map<string, LivePlayer>
  teams: LiveTeam[]
  kickedUserIds: Set<string>
  questions: LiveQuestion[]
  questionIndex: number
  questionStartedAt: number
  /** Time paused during the question in play (it does not count against the answer's speed). */
  questionPausedMs: number
  roundAnswers: Map<string, RoundAnswer>
  relayTeams: Map<string, RelayTeamState>
  winnerTeamId: string | null
  wordStats: Map<string, WordTally>
  /** When the phase in play ends by itself (0 = when the host moves on), and how long it was. */
  phaseEndsAt: number
  phaseDurationMs: number
  phaseSeq: number
  paused: boolean
  pausedAt: number
  pausedRemainingMs: number
  totalPausedMs: number
  /** The whole game's time limit (0 = none). */
  gameEndsAt: number
  locked: boolean
  startedAt: number | null
  finishedAt: number | null
  lastActivityAt: number
  // not saved
  phaseTimer: ReturnType<typeof setTimeout> | null
  relayTimers: Map<string, ReturnType<typeof setTimeout>>
  saveTimer: ReturnType<typeof setTimeout> | null
  hostStreams: Set<LiveStream>
  playerStreams: Map<string, Set<LiveStream>>
}

const ROOM_TTL_MS = 4 * 60 * 60 * 1000
const LEADERBOARD_MIN_MS = 3000
const rooms = new Map<string, LiveRoom>()
const restoring = new Map<string, Promise<LiveRoom | null>>()

const cleanPin = (pin: string) => String(pin ?? '').replace(/\D/g, '').slice(0, 8)

function gcRooms() {
  const cutoff = Date.now() - ROOM_TTL_MS
  for (const [pin, room] of rooms) {
    if (room.lastActivityAt < cutoff) {
      clearRoomTimers(room)
      rooms.delete(pin)
    }
  }
}

function clearRoomTimers(room: LiveRoom) {
  if (room.phaseTimer) clearTimeout(room.phaseTimer)
  room.phaseTimer = null
  for (const t of room.relayTimers.values()) clearTimeout(t)
  room.relayTimers.clear()
}

// ---------- saving and restoring ----------

function serializeRoom(room: LiveRoom) {
  return {
    v: 3,
    gameId: room.gameId,
    pin: room.pin,
    source: room.source,
    deckId: room.deckId,
    grammarTopicId: room.grammarTopicId,
    deckTitle: room.deckTitle,
    hostId: room.hostId,
    groupName: room.groupName,
    config: room.config,
    cards: room.cards,
    grammarPool: room.grammarPool,
    grammarQuestions: room.grammarQuestions,
    phase: room.phase,
    players: [...room.players.values()],
    teams: room.teams,
    kickedUserIds: [...room.kickedUserIds],
    questions: room.questions,
    questionIndex: room.questionIndex,
    questionStartedAt: room.questionStartedAt,
    questionPausedMs: room.questionPausedMs,
    roundAnswers: [...room.roundAnswers.entries()],
    relayTeams: [...room.relayTeams.values()],
    winnerTeamId: room.winnerTeamId,
    wordStats: [...room.wordStats.values()],
    phaseEndsAt: room.phaseEndsAt,
    phaseDurationMs: room.phaseDurationMs,
    paused: room.paused,
    pausedAt: room.pausedAt,
    pausedRemainingMs: room.pausedRemainingMs,
    totalPausedMs: room.totalPausedMs,
    gameEndsAt: room.gameEndsAt,
    locked: room.locked,
    startedAt: room.startedAt,
    finishedAt: room.finishedAt,
    lastActivityAt: room.lastActivityAt
  }
}
type SavedRoom = ReturnType<typeof serializeRoom>

function roomFromSaved(s: SavedRoom): LiveRoom {
  return {
    ...s,
    // Saved before grammar games existed: a deck game.
    source: s.source ?? 'DECK',
    grammarTopicId: s.grammarTopicId ?? null,
    grammarPool: s.grammarPool ?? [],
    grammarQuestions: s.grammarQuestions ?? [],
    players: new Map(s.players.map(p => [p.id, { ...p, avatar: p.avatar ?? null, answers: p.answers ?? [], lastRank: p.lastRank ?? null }])),
    kickedUserIds: new Set(s.kickedUserIds ?? []),
    roundAnswers: new Map(s.roundAnswers),
    relayTeams: new Map(s.relayTeams.map(t => [t.id, t])),
    wordStats: new Map(s.wordStats.map(w => [w.cardId, w])),
    phaseSeq: 0,
    phaseTimer: null,
    relayTimers: new Map(),
    saveTimer: null,
    hostStreams: new Set(),
    playerStreams: new Map()
  }
}

async function writeState(room: LiveRoom) {
  if (room.saveTimer) clearTimeout(room.saveTimer)
  room.saveTimer = null
  if (room.phase === 'FINISHED') return
  await useDb().update(vocabLiveGames).set({
    state: serializeRoom(room),
    status: room.phase === 'LOBBY' ? 'LOBBY' : 'PLAYING',
    playerCount: room.players.size
  }).where(eq(vocabLiveGames.id, room.gameId)).catch(e => console.warn('[vocab-live] could not save the game:', e))
}

/** Saves the game soon (answers come in bursts: one write for them all). */
function saveSoon(room: LiveRoom) {
  if (room.saveTimer || room.phase === 'FINISHED') return
  room.saveTimer = setTimeout(() => { void writeState(room) }, 800)
}

/** A running room by PIN: from memory, or restored from the database after a restart. */
async function getRoom(pin: string): Promise<LiveRoom | null> {
  const p = cleanPin(pin)
  if (!p) return null
  const live = rooms.get(p)
  if (live) return live
  const pending = restoring.get(p)
  if (pending) return pending
  const job = (async () => {
    const [row] = await useDb().select({ state: vocabLiveGames.state }).from(vocabLiveGames)
      .where(and(eq(vocabLiveGames.pin, p), inArray(vocabLiveGames.status, ['LOBBY', 'PLAYING']), isNotNull(vocabLiveGames.state),
        gt(vocabLiveGames.createdAt, new Date(Date.now() - ROOM_TTL_MS))))
      .orderBy(desc(vocabLiveGames.createdAt)).limit(1)
    const saved = row?.state as SavedRoom | null
    if (!saved || saved.v !== 2 || saved.lastActivityAt < Date.now() - ROOM_TTL_MS) return null
    const room = roomFromSaved(saved)
    rooms.set(p, room)
    // Teams waiting for a fresh card get one; the phase's deadline is armed again.
    if (room.phase === 'RELAY_RACING') {
      for (const team of room.relayTeams.values()) if (team.waitingNext || !team.question) dealRelayRound(room, team)
    }
    armPhaseTimer(room)
    return room
  })().finally(() => restoring.delete(p))
  restoring.set(p, job)
  return job
}

async function requireRoom(pin: string) {
  gcRooms()
  const room = await getRoom(pin)
  if (!room) throw createError({ statusCode: 404, message: 'Game PIN not found or the game has ended' })
  return room
}

async function generatePin(): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const pin = String(randomInt(100000, 1000000))
    if (rooms.has(pin)) continue
    const [taken] = await useDb().select({ id: vocabLiveGames.id }).from(vocabLiveGames)
      .where(and(eq(vocabLiveGames.pin, pin), inArray(vocabLiveGames.status, ['LOBBY', 'PLAYING']), gt(vocabLiveGames.createdAt, new Date(Date.now() - ROOM_TTL_MS))))
      .limit(1)
    if (!taken) return pin
  }
  return String(randomInt(1000000, 10000000))
}

// ---------- teams ----------

const isTeamMode = (room: LiveRoom) => room.config.mode !== 'CLASSIC'
const isGrammar = (room: LiveRoom) => room.source === 'GRAMMAR'
/** How many questions this game asks. */
const questionTotal = (room: LiveRoom) => (isGrammar(room) ? room.grammarQuestions.length : room.questions.length)
/**
 * A grammar game's questions: those of the exercise types the host chose, in the topic's order (all of
 * them when none is chosen, or when none of the chosen types is in the topic).
 */
function grammarSelection(pool: GrammarLiveSource[], types: readonly string[] | undefined) {
  if (!types?.length) return pool
  const picked = pool.filter(q => types.includes(q.type))
  return picked.length ? picked : pool
}
function grammarTypeCounts(pool: GrammarLiveSource[]) {
  const counts: Partial<Record<LmsQuestionType, number>> = {}
  for (const q of pool) counts[q.type as LmsQuestionType] = (counts[q.type as LmsQuestionType] ?? 0) + 1
  return counts
}
/**
 * A config for this room, its question count capped by the questions there are (for a grammar game,
 * those of the chosen types). A grammar game has no Relay (its questions are not one-tap cards).
 */
function roomConfig(room: Pick<LiveRoom, 'source' | 'cards' | 'grammarPool'>, raw: Partial<VocabLiveConfig>, base?: VocabLiveConfig) {
  const types = normalizeLiveConfig(raw, 0, base).grammarTypes
  const size = room.source === 'GRAMMAR' ? grammarSelection(room.grammarPool, types).length : room.cards.length
  const c = normalizeLiveConfig(raw, size, base)
  if (room.source !== 'GRAMMAR') return { ...c, grammarTypes: [] }
  return c.mode === 'RELAY' ? { ...c, mode: 'CLASSIC' as const } : c
}
const teamOf = (room: LiveRoom, teamId: string | null) => (teamId ? room.teams.find(t => t.id === teamId) ?? null : null)
const membersOf = (room: LiveRoom, teamId: string) => [...room.players.values()].filter(p => p.teamId === teamId)

function newTeam(room: LiveRoom): LiveTeam | null {
  const preset = TEAM_PALETTE.find(p => !room.teams.some(t => t.id === p.id))
  return preset ? { id: preset.id, name: preset.name, emoji: preset.emoji, color: preset.color } : null
}

function smallestTeam(room: LiveRoom): LiveTeam | null {
  let best: LiveTeam | null = null
  let min = Infinity
  for (const t of room.teams) {
    const n = membersOf(room, t.id).length
    if (n < min) {
      min = n
      best = t
    }
  }
  return best
}

/** Everyone without a team goes to the smallest team. */
function placeUnassigned(room: LiveRoom) {
  if (!isTeamMode(room)) return
  for (const p of [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)) {
    if (!p.teamId) p.teamId = smallestTeam(room)?.id ?? null
  }
}

/**
 * Keeps the team list right for the settings: none in Classic; as many as the players need in
 * "by size" (never dropping a team someone is in); the set number otherwise (members of a dropped
 * team go back to being unplaced). "By size" and "by number" then place everyone without a team.
 */
function syncTeams(room: LiveRoom) {
  if (!isTeamMode(room)) {
    room.teams = []
    for (const p of room.players.values()) p.teamId = null
    return
  }
  const c = room.config
  const want = c.teamSetup === 'BY_SIZE' ? teamsForSize(room.players.size, c.teamSize) : c.teamCount
  while (room.teams.length < want) {
    const t = newTeam(room)
    if (!t) break
    room.teams.push(t)
  }
  for (let i = room.teams.length - 1; i >= 0 && room.teams.length > want; i--) {
    const t = room.teams[i]!
    if (c.teamSetup === 'BY_SIZE' && membersOf(room, t.id).length) continue
    room.teams.splice(i, 1)
  }
  const ids = new Set(room.teams.map(t => t.id))
  for (const p of room.players.values()) if (p.teamId && !ids.has(p.teamId)) p.teamId = null
  if (c.teamSetup === 'BY_SIZE' || c.teamSetup === 'BY_COUNT') placeUnassigned(room)
}

/** Shares everyone out again, at random and evenly, across the teams. */
function balanceTeams(room: LiveRoom) {
  if (!isTeamMode(room)) return
  if (room.config.teamSetup === 'BY_SIZE') {
    for (const p of room.players.values()) p.teamId = null
    room.teams = []
  }
  syncTeams(room)
  const list = shuffleList([...room.players.values()])
  list.forEach((p, i) => { p.teamId = room.teams[i % Math.max(1, room.teams.length)]?.id ?? null })
}

// ---------- views ----------

const accuracy = (p: { correct: number, wrong: number }) => (p.correct + p.wrong ? Math.round(p.correct / (p.correct + p.wrong) * 100) : 0)
const connected = (room: LiveRoom, playerId: string) => (room.playerStreams.get(playerId)?.size ?? 0) > 0

function rankedPlayers(room: LiveRoom) {
  return [...room.players.values()]
    .sort((a, b) => b.score - a.score || b.correct - a.correct || a.wrong - b.wrong || a.joinedAt - b.joinedAt)
    .map((p, i) => ({
      id: p.id,
      name: p.name,
      avatarUrl: p.avatarUrl,
      avatar: p.avatar,
      userId: p.userId,
      teamId: p.teamId,
      team: teamOf(room, p.teamId),
      score: p.score,
      streak: p.streak,
      bestStreak: p.bestStreak,
      correct: p.correct,
      wrong: p.wrong,
      accuracy: accuracy(p),
      xpAwarded: p.xpAwarded,
      rank: i + 1,
      /** Places moved since the question started (+ is up). */
      rankDelta: p.lastRank == null ? 0 : p.lastRank - (i + 1),
      connected: connected(room, p.id),
      answered: room.roundAnswers.has(p.id)
    }))
}

function teamStandings(room: LiveRoom) {
  if (room.config.mode === 'RELAY') {
    return [...room.relayTeams.values()]
      .map((t) => {
        const meta = teamOf(room, t.id) ?? { id: t.id, name: t.id, emoji: '⭐', color: '#6366f1' }
        return {
          ...meta,
          score: t.score,
          target: room.config.relayGoal === 'TARGET' ? room.config.relayTarget : null,
          streak: t.streak,
          bestStreak: t.bestStreak,
          mistakes: t.mistakes,
          memberCount: t.memberIds.length,
          members: t.memberIds.map(id => room.players.get(id)?.name).filter((n): n is string => !!n),
          lastEvent: t.lastEvent,
          winner: room.winnerTeamId === t.id
        }
      })
      .sort((a, b) => Number(b.winner) - Number(a.winner) || b.score - a.score || a.mistakes - b.mistakes)
  }
  if (room.config.mode === 'TEAM_BATTLE') {
    return room.teams
      .map((t) => {
        const members = membersOf(room, t.id)
        const total = members.reduce((s, p) => s + p.score, 0)
        return {
          ...t,
          // A team's score is its members' average, so a small team is not behind for being small.
          score: members.length ? Math.round(total / members.length) : 0,
          totalScore: total,
          correct: members.reduce((s, p) => s + p.correct, 0),
          memberCount: members.length,
          members: members.map(p => p.name)
        }
      })
      .filter(t => t.memberCount > 0)
      .sort((a, b) => b.score - a.score || b.totalScore - a.totalScore)
  }
  return []
}

function optionCounts(room: LiveRoom): number[] {
  const g = isGrammar(room) ? room.grammarQuestions[room.questionIndex] : null
  const length = g ? grammarLiveChoices(g.source)?.length ?? 0 : room.questions[room.questionIndex]?.options.length ?? 4
  const counts = Array.from({ length }, () => 0)
  for (const ans of room.roundAnswers.values()) {
    if (ans.optionIndex >= 0 && ans.optionIndex < counts.length) counts[ans.optionIndex]!++
  }
  return counts
}

function timing(room: LiveRoom) {
  return {
    phaseEndsAt: room.phaseEndsAt,
    phaseDurationMs: room.phaseDurationMs,
    paused: room.paused,
    pausedRemainingMs: room.paused ? room.pausedRemainingMs : 0,
    gameEndsAt: room.gameEndsAt,
    serverNow: Date.now()
  }
}

function questionView(room: LiveRoom) {
  if (isGrammar(room)) return null
  const q = room.questions[room.questionIndex]
  if (!q || (room.phase !== 'QUESTION' && room.phase !== 'REVEAL')) return null
  const shown = room.phase === 'REVEAL'
  return {
    index: q.index,
    promptKind: q.promptKind,
    prompt: q.prompt,
    subPrompt: q.subPrompt,
    audioTerm: q.audioTerm,
    options: q.options,
    correctIndex: shown ? q.correctIndex : null,
    correctText: shown ? q.correctText : null
  }
}

/** The grammar question in play as everyone sees it (the answer in words once it is shown). */
function grammarView(room: LiveRoom, host: boolean): GrammarLiveView | null {
  const g = isGrammar(room) ? room.grammarQuestions[room.questionIndex] : null
  if (!g || (room.phase !== 'QUESTION' && room.phase !== 'REVEAL')) return null
  const shown = room.phase === 'REVEAL'
  const q = g.source
  const choices = grammarLiveChoices(q)
  let tally: GrammarLiveView['tally'] = null
  if (shown && host) {
    tally = { correct: 0, partial: 0, wrong: 0, none: 0 }
    for (const p of room.players.values()) {
      const a = room.roundAnswers.get(p.id)
      if (!a) tally.none++
      else if (a.correct) tally.correct++
      else if ((a.grade?.earned ?? 0) > 0) tally.partial++
      else tally.wrong++
    }
  }
  return {
    index: g.index,
    type: q.type as LmsQuestionType,
    gameTitle: q.gameTitle,
    question: { ...sanitizeQuestionForStudent(q), exerciseId: q.gameId, position: q.position } as GrammarLiveView['question'],
    choices,
    correctValues: shown && choices ? ((gradeLmsQuestion(q, null).expected ?? []) as string[]).map(v => String(v).toUpperCase()) : null,
    answerLines: shown ? grammarAnswerLines(q) : null,
    tally
  }
}

function buildHostState(room: LiveRoom) {
  return {
    role: 'host' as const,
    gameId: room.gameId,
    pin: room.pin,
    source: room.source,
    deckId: room.deckId,
    grammarTopicId: room.grammarTopicId,
    deckTitle: room.deckTitle,
    groupName: room.groupName,
    config: room.config,
    phase: room.phase,
    locked: room.locked,
    ...timing(room),
    playerCount: room.players.size,
    connectedCount: [...room.players.keys()].filter(id => connected(room, id)).length,
    players: rankedPlayers(room),
    teamList: room.teams,
    teams: teamStandings(room),
    questionIndex: room.questionIndex,
    totalQuestions: questionTotal(room),
    double: isDoubleQuestion(room.config.scoring, room.questionIndex, questionTotal(room)),
    answeredCount: room.roundAnswers.size,
    question: questionView(room),
    grammar: grammarView(room, true),
    /** A grammar game: the topic's questions by exercise type (the lobby's type picker). */
    grammarTypeCounts: isGrammar(room) ? grammarTypeCounts(room.grammarPool) : null,
    distribution: room.phase === 'REVEAL' ? optionCounts(room) : null,
    hardestWords: room.phase === 'FINISHED' ? summarizeHardestWords([...room.wordStats.values()], 8) : [] as LiveWordStat[]
  }
}

function buildPlayerState(room: LiveRoom, playerId: string) {
  const player = room.players.get(playerId)
  if (!player) return { kicked: true, phase: 'FINISHED' as const }
  const standings = rankedPlayers(room)
  const me = standings.find(p => p.id === playerId)!
  const myAnswer = room.roundAnswers.get(playerId) ?? null
  const relayTeam = player.teamId ? room.relayTeams.get(player.teamId) ?? null : null
  const relayQ = relayTeam?.question ?? null
  const showTeams = room.phase === 'FINISHED' || room.phase === 'LEADERBOARD' || room.config.mode === 'TEAM_BATTLE'
  return {
    role: 'player' as const,
    pin: room.pin,
    source: room.source,
    deckTitle: room.deckTitle,
    groupName: room.groupName,
    config: room.config,
    phase: room.phase,
    locked: room.locked,
    ...timing(room),
    playerCount: room.players.size,
    me,
    team: teamOf(room, player.teamId),
    teammates: player.teamId ? membersOf(room, player.teamId).map(p => ({ id: p.id, name: p.name })) : [],
    // Choosing a team in the lobby: each team and how many are in it.
    teamChoices: room.phase === 'LOBBY' && room.config.teamSetup === 'CHOOSE' && isTeamMode(room)
      ? room.teams.map(t => ({ ...t, count: membersOf(room, t.id).length }))
      : [],
    teams: showTeams ? teamStandings(room) : [],
    leaderboard: room.phase === 'LEADERBOARD' || room.phase === 'FINISHED' ? standings.slice(0, 5) : [],
    podium: room.phase === 'FINISHED' ? standings.slice(0, 3) : [],
    questionIndex: room.questionIndex,
    totalQuestions: questionTotal(room),
    double: isDoubleQuestion(room.config.scoring, room.questionIndex, questionTotal(room)),
    question: questionView(room),
    grammar: grammarView(room, false),
    myGrammar: isGrammar(room) && myAnswer
      ? {
          answer: myAnswer.answer ?? null,
          grade: room.phase === 'REVEAL' ? myAnswer.grade ?? null : null,
          points: room.phase === 'REVEAL' ? myAnswer.points : null
        }
      : null,
    myAnswer: myAnswer
      ? {
          optionIndex: myAnswer.optionIndex,
          correct: room.phase === 'REVEAL' ? myAnswer.correct : null,
          points: room.phase === 'REVEAL' ? myAnswer.points : null
        }
      : null,
    relay: room.config.mode === 'RELAY' && relayTeam
      ? {
          score: relayTeam.score,
          target: room.config.relayGoal === 'TARGET' ? room.config.relayTarget : null,
          streak: relayTeam.streak,
          mistakes: relayTeam.mistakes,
          roundId: relayTeam.roundId,
          waitingNext: relayTeam.waitingNext,
          lastEvent: relayTeam.lastEvent,
          promptKind: relayQ?.promptKind ?? null,
          prompt: relayQ?.prompt ?? '',
          subPrompt: relayQ?.subPrompt ?? null,
          audioTerm: relayQ?.audioTerm ?? '',
          options: relayTeam.playerOptions[playerId] ?? []
        }
      : null
  }
}

async function broadcastRoom(room: LiveRoom) {
  room.lastActivityAt = Date.now()
  const hostPayload = JSON.stringify({ type: 'state', state: buildHostState(room) })
  const tasks: Promise<unknown>[] = []
  for (const s of room.hostStreams) tasks.push(s.push(hostPayload).catch(() => {}))
  for (const [pid, streams] of room.playerStreams) {
    const payload = JSON.stringify({ type: 'state', state: buildPlayerState(room, pid) })
    for (const s of streams) tasks.push(s.push(payload).catch(() => {}))
  }
  await Promise.all(tasks)
}

async function pushTo(room: LiveRoom, playerIds: string[]) {
  room.lastActivityAt = Date.now()
  const hostPayload = JSON.stringify({ type: 'state', state: buildHostState(room) })
  const tasks: Promise<unknown>[] = []
  for (const s of room.hostStreams) tasks.push(s.push(hostPayload).catch(() => {}))
  for (const pid of playerIds) {
    const streams = room.playerStreams.get(pid)
    if (!streams?.size) continue
    const payload = JSON.stringify({ type: 'state', state: buildPlayerState(room, pid) })
    for (const s of streams) tasks.push(s.push(payload).catch(() => {}))
  }
  await Promise.all(tasks)
}

/** Tells everyone, and saves the game soon. */
async function commit(room: LiveRoom, saveNow = false) {
  await broadcastRoom(room)
  if (saveNow) await writeState(room)
  else saveSoon(room)
}

/** A card's (or a grammar question's) right and wrong answers, for the hardest words (questions) at the end. */
function recordWordStat(room: LiveRoom, player: LivePlayer, cardId: string, correct: boolean) {
  player.answers.push({ cardId, correct })
  let entry = room.wordStats.get(cardId)
  if (!entry) {
    const card = room.cards.find(c => c.id === cardId)
    const q = card ? null : room.grammarPool.find(x => x.id === cardId)
    if (!card && !q) return
    entry = card
      ? { cardId, term: card.term, translation: localMeaningOf(card, room.config.locale), correct: 0, wrong: 0 }
      : { cardId, term: grammarStatLabel(q!), translation: q!.gameTitle, correct: 0, wrong: 0 }
    room.wordStats.set(cardId, entry)
  }
  if (correct) entry.correct++
  else entry.wrong++
}

/** A grammar question in a line: its prompt, or the sentence it is about. */
function grammarStatLabel(q: GrammarLiveSource) {
  // "Find the mistake." or "Make a sentence." says little: name the sentence instead.
  const own = q.type === 'ERROR_SPOT'
    ? q.context
    : q.type === 'SENTENCE_BUILD'
      ? grammarAnswerLines(q)[0]
      : null
  const text = (own || q.prompt || q.context || '').replace(/<[^>]+>/g, ' ').replace(/\{\{\s*\d+\s*\}\}/g, '___').replace(/\s+/g, ' ').trim()
  return text.length > 90 ? `${text.slice(0, 88)}…` : text || q.gameTitle
}

// ---------- the clock ----------

function armPhaseTimer(room: LiveRoom) {
  if (room.phaseTimer) clearTimeout(room.phaseTimer)
  room.phaseTimer = null
  if (!room.phaseEndsAt || room.paused || room.phase === 'FINISHED' || room.phase === 'LOBBY') return
  const seq = room.phaseSeq
  room.phaseTimer = setTimeout(() => {
    room.phaseTimer = null
    if (room.phaseSeq !== seq || room.paused) return
    void onPhaseDeadline(room).catch(e => console.warn('[vocab-live] timer:', e))
  }, Math.max(0, room.phaseEndsAt - Date.now()) + 120)
}

/** Enters a phase; `ms` > 0 ends it by itself after that long. */
function setPhase(room: LiveRoom, phase: LivePhase, ms = 0) {
  room.phase = phase
  room.phaseSeq++
  room.paused = false
  room.pausedRemainingMs = 0
  room.phaseEndsAt = ms > 0 ? Date.now() + ms : 0
  room.phaseDurationMs = ms > 0 ? ms : 0
  armPhaseTimer(room)
}

async function onPhaseDeadline(room: LiveRoom) {
  switch (room.phase) {
    case 'COUNTDOWN': beginQuestion(room, room.questionIndex); break
    case 'QUESTION': revealQuestion(room); break
    case 'REVEAL': await afterReveal(room); break
    case 'LEADERBOARD': await goToQuestion(room, room.questionIndex + 1); break
    case 'RELAY_RACING': await finishLiveGame(room); return
    default: return
  }
  await commit(room, true)
}

const gameTimeUp = (room: LiveRoom) => room.gameEndsAt > 0 && Date.now() >= room.gameEndsAt

/** The next question (after a countdown when set), or the end when there are none or the time is up. */
async function goToQuestion(room: LiveRoom, index: number) {
  if (index >= questionTotal(room) || gameTimeUp(room)) {
    await finishLiveGame(room)
    return
  }
  const ranks = rankedPlayers(room)
  for (const r of ranks) {
    const p = room.players.get(r.id)
    if (p) p.lastRank = r.rank
  }
  room.questionIndex = index
  room.roundAnswers.clear()
  if (room.config.countdownSeconds > 0) setPhase(room, 'COUNTDOWN', room.config.countdownSeconds * 1000)
  else beginQuestion(room, index)
}

function beginQuestion(room: LiveRoom, index: number) {
  room.questionIndex = index
  room.roundAnswers.clear()
  room.questionStartedAt = Date.now()
  room.questionPausedMs = 0
  const g = isGrammar(room) ? room.grammarQuestions[index] : null
  setPhase(room, 'QUESTION', (g ? g.seconds : room.config.timePerQuestion) * 1000)
}

function revealQuestion(room: LiveRoom) {
  if (room.phase !== 'QUESTION') return
  // No answer in time ends a streak (unless streaks are safe).
  if (!room.config.safeStreak) {
    for (const p of room.players.values()) if (!room.roundAnswers.has(p.id)) p.streak = 0
  }
  setPhase(room, 'REVEAL', room.config.autoAdvance ? room.config.revealSeconds * 1000 : 0)
}

async function afterReveal(room: LiveRoom) {
  const last = room.questionIndex + 1 >= questionTotal(room)
  if (last || gameTimeUp(room)) {
    await finishLiveGame(room)
    return
  }
  if (room.config.showLeaderboard) {
    setPhase(room, 'LEADERBOARD', room.config.autoAdvance ? Math.max(LEADERBOARD_MIN_MS, room.config.revealSeconds * 1000) : 0)
    return
  }
  await goToQuestion(room, room.questionIndex + 1)
}

function pauseGame(room: LiveRoom) {
  if (room.paused || room.phase === 'LOBBY' || room.phase === 'FINISHED') return
  room.paused = true
  room.pausedAt = Date.now()
  room.pausedRemainingMs = room.phaseEndsAt ? Math.max(0, room.phaseEndsAt - Date.now()) : 0
  if (room.phaseTimer) clearTimeout(room.phaseTimer)
  room.phaseTimer = null
}

function resumeGame(room: LiveRoom) {
  if (!room.paused) return
  const pausedFor = Math.max(0, Date.now() - room.pausedAt)
  room.paused = false
  room.totalPausedMs += pausedFor
  if (room.phase === 'QUESTION') room.questionPausedMs += pausedFor
  if (room.gameEndsAt) room.gameEndsAt += pausedFor
  if (room.phaseEndsAt) room.phaseEndsAt = Date.now() + room.pausedRemainingMs
  room.pausedRemainingMs = 0
  armPhaseTimer(room)
}

function addTime(room: LiveRoom, seconds: number) {
  const ms = Math.max(5, Math.min(120, Math.round(seconds) || 10)) * 1000
  if (!room.phaseEndsAt || !['QUESTION', 'COUNTDOWN', 'RELAY_RACING', 'REVEAL', 'LEADERBOARD'].includes(room.phase)) return
  room.phaseDurationMs += ms
  if (room.paused) room.pausedRemainingMs += ms
  else {
    room.phaseEndsAt += ms
    armPhaseTimer(room)
  }
}

// ---------- relay ----------

function relayPhaseMs(c: VocabLiveConfig) {
  if (c.relayGoal === 'TIME') return c.relayMinutes * 60_000
  return c.gameMinutes > 0 ? c.gameMinutes * 60_000 : 0
}

function dealRelayRound(room: LiveRoom, team: RelayTeamState, avoidCardId?: string) {
  const t = room.relayTimers.get(team.id)
  if (t) clearTimeout(t)
  room.relayTimers.delete(team.id)
  if (!team.memberIds.length) return
  const candidates = room.cards.length > 1 && avoidCardId ? room.cards.filter(c => c.id !== avoidCardId) : room.cards
  const card = candidates[Math.floor(Math.random() * candidates.length)]!
  const q = buildLiveQuestion(card, room.cards, room.config.promptType, room.config.locale, team.roundId)
  // Distractors from the whole deck, so teammates hold different cards.
  const answerIsTerm = q.promptKind !== 'EN_TO_LOCAL'
  const pool = room.cards
    .filter(c => c.id !== card.id)
    .map(c => (answerIsTerm ? c.term.trim() : localMeaningOf(c, room.config.locale)))
    .filter(Boolean)
  const online = team.memberIds.filter(id => connected(room, id))
  team.roundId++
  team.question = q
  team.waitingNext = false
  team.playerOptions = distributeRelayOptions(q.correctText, pool, team.memberIds, 4, Math.random, online)
  team.holderId = Object.entries(team.playerOptions).find(([, opts]) => opts.includes(q.correctText))?.[0] ?? null
}

function newRelayTeam(id: string, memberIds: string[]): RelayTeamState {
  return { id, memberIds, score: 0, streak: 0, bestStreak: 0, mistakes: 0, roundId: 0, question: null, playerOptions: {}, holderId: null, lastEvent: null, waitingNext: false }
}

/** A player leaves a relay team (removed, or moved): the team is dealt again when they held the answer. */
function leaveRelayTeam(room: LiveRoom, playerId: string) {
  for (const team of room.relayTeams.values()) {
    if (!team.memberIds.includes(playerId)) continue
    team.memberIds = team.memberIds.filter(id => id !== playerId)
    if (!team.memberIds.length) {
      room.relayTeams.delete(team.id)
      continue
    }
    if (team.holderId === playerId || !team.waitingNext) dealRelayRound(room, team, team.question?.cardId)
  }
}

// ---------- the end ----------

async function finishLiveGame(room: LiveRoom) {
  if (room.phase === 'FINISHED') return
  clearRoomTimers(room)
  if (room.saveTimer) clearTimeout(room.saveTimer)
  room.saveTimer = null
  room.phase = 'FINISHED'
  room.phaseSeq++
  room.phaseEndsAt = 0
  room.paused = false
  room.finishedAt = Date.now()
  if (room.config.mode === 'RELAY' && !room.winnerTeamId) room.winnerTeamId = teamStandings(room)[0]?.id ?? null

  const ranked = rankedPlayers(room)
  // XP for signed-in players (the podium a little more).
  await Promise.all(ranked.map(async (r) => {
    const p = room.players.get(r.id)
    if (!p?.userId) return
    const podiumBonus = r.rank === 1 ? 15 : r.rank === 2 ? 10 : r.rank === 3 ? 5 : 0
    const xp = Math.max(5, Math.min(50, p.correct * XP.card + podiumBonus))
    p.xpAwarded = await awardXpQuietly(p.userId, 'deck', xp, `vocab-live:${room.gameId}:${p.userId}`)
  }))

  // Class mode, grammar: each student's game is a play of the topic.
  if (room.config.groupId && isGrammar(room) && room.grammarTopicId) {
    const rows = [...room.players.values()].filter(p => p.userId && p.answers.length).map(p => ({
      userId: p.userId!,
      topicId: room.grammarTopicId!,
      gameId: null,
      percent: Math.round((p.correct / p.answers.length) * 100),
      correct: p.correct,
      total: p.answers.length
    }))
    if (rows.length) await useDb().insert(grammarPlays).values(rows).catch(e => console.warn('[vocab-live] grammar plays:', e))
  }
  // Class mode: each student's answers count towards their progress in the deck.
  if (room.config.groupId && room.deckId) {
    const [deck] = await useDb().select().from(vocabDecks).where(eq(vocabDecks.id, room.deckId)).limit(1)
    if (deck) {
      const seconds = room.startedAt ? Math.round((room.finishedAt - room.startedAt - room.totalPausedMs) / 1000) : null
      for (const p of room.players.values()) {
        if (!p.userId || !p.answers.length) continue
        await recordAnswers(p.userId, deck, p.answers, { durationSeconds: seconds, xp: false }).catch(e => console.warn('[vocab-live] progress:', e))
      }
    }
  }

  // Ranked again: now with the XP each player was given.
  const final = rankedPlayers(room)
  const words = [...room.wordStats.values()].map(w => ({ ...w, accuracy: accuracy(w) }))
  const summary = {
    podium: final.slice(0, 5),
    teams: teamStandings(room),
    hardestWords: summarizeHardestWords([...room.wordStats.values()], 8),
    players: final.map(r => ({ rank: r.rank, name: r.name, userId: r.userId, team: r.team?.name ?? null, score: r.score, correct: r.correct, wrong: r.wrong, accuracy: r.accuracy, bestStreak: r.bestStreak, xp: r.xpAwarded })),
    words,
    source: room.source,
    deckTitle: room.deckTitle,
    groupName: room.groupName,
    questionCount: room.config.mode === 'RELAY' ? null : questionTotal(room),
    durationSeconds: room.startedAt ? Math.round((room.finishedAt - room.startedAt - room.totalPausedMs) / 1000) : null
  }
  await useDb().update(vocabLiveGames).set({
    status: 'FINISHED',
    playerCount: room.players.size,
    summary,
    state: null,
    finishedAt: new Date(room.finishedAt)
  }).where(eq(vocabLiveGames.id, room.gameId)).catch(e => console.warn('[vocab-live] failed to save the finish:', e))
  await broadcastRoom(room)
}

// ---------- create, preview, join ----------

/**
 * A teacher opens a room for one of their decks, or one of their grammar topics (in class mode, for
 * one of their groups).
 */
export async function createVocabLiveGame(host: { id: string, role: string }, body: { deckId?: string, grammarTopicId?: string } & Partial<VocabLiveConfig>) {
  gcRooms()
  const db = useDb()
  const source: LiveSource = body.grammarTopicId ? 'GRAMMAR' : 'DECK'
  let title: string
  let deckId: string | null = null
  let grammarTopicId: string | null = null
  let cards: LiveCardSource[] = []
  let grammarPool: GrammarLiveSource[] = []
  if (source === 'GRAMMAR') {
    const { topic, questions } = await grammarLiveTopic(host, String(body.grammarTopicId ?? ''))
    title = topic.title
    grammarTopicId = topic.id
    grammarPool = questions
  } else {
    const id = String(body.deckId ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, message: 'Select a vocabulary deck' })
    const [deck] = await db.select().from(vocabDecks).where(eq(vocabDecks.id, id)).limit(1)
    if (!deck) throw createError({ statusCode: 404, message: 'Deck not found' })
    if (deck.visibility !== 'PUBLIC' && deck.teacherId !== host.id && host.role !== 'admin') {
      throw createError({ statusCode: 403, message: 'You can only host live games for your own or public decks' })
    }
    cards = await db.select({
      id: vocabCards.id, term: vocabCards.term, partOfSpeech: vocabCards.partOfSpeech, ipa: vocabCards.ipa,
      definition: vocabCards.definition, translationUz: vocabCards.translationUz, translationRu: vocabCards.translationRu
    }).from(vocabCards).where(eq(vocabCards.deckId, deck.id)).orderBy(asc(vocabCards.position))
    if (cards.length < 4) throw createError({ statusCode: 400, message: 'A deck needs at least 4 cards to start a live game' })
    title = deck.title
    deckId = deck.id
  }

  // A grammar game asks every question of the chosen types unless told otherwise.
  const chosen = source === 'GRAMMAR' ? grammarSelection(grammarPool, normalizeLiveConfig(body, 0).grammarTypes).length : 0
  const raw = source === 'GRAMMAR' && body.questionCount == null ? { ...body, questionCount: chosen } : body
  const config = roomConfig({ source, cards, grammarPool }, raw)
  let groupName: string | null = null
  if (config.groupId) {
    const [g] = await db.select({ id: classGroups.id, name: classGroups.name, teacherId: classGroups.teacherId }).from(classGroups).where(eq(classGroups.id, config.groupId)).limit(1)
    if (!g || (g.teacherId !== host.id && host.role !== 'admin')) throw createError({ statusCode: 400, message: 'Pick one of your groups' })
    groupName = g.name
  }
  const pin = await generatePin()
  const [created] = await db.insert(vocabLiveGames).values({
    pin, deckId, grammarTopicId, hostId: host.id, mode: config.mode, promptType: config.promptType, status: 'LOBBY', config, groupId: config.groupId
  }).returning({ id: vocabLiveGames.id })
  if (deckId) await db.update(vocabDecks).set({ playsCount: sql`${vocabDecks.playsCount} + 1` }).where(eq(vocabDecks.id, deckId)).catch(() => {})

  const room: LiveRoom = {
    gameId: created!.id, pin, source, deckId, grammarTopicId, deckTitle: title, hostId: host.id, groupName, config, cards, grammarPool, grammarQuestions: [],
    phase: 'LOBBY', players: new Map(), teams: [], kickedUserIds: new Set(),
    questions: [], questionIndex: 0, questionStartedAt: 0, questionPausedMs: 0,
    roundAnswers: new Map(), relayTeams: new Map(), winnerTeamId: null, wordStats: new Map(),
    phaseEndsAt: 0, phaseDurationMs: 0, phaseSeq: 0, paused: false, pausedAt: 0, pausedRemainingMs: 0, totalPausedMs: 0,
    gameEndsAt: 0, locked: false, startedAt: null, finishedAt: null, lastActivityAt: Date.now(),
    phaseTimer: null, relayTimers: new Map(), saveTimer: null, hostStreams: new Set(), playerStreams: new Map()
  }
  syncTeams(room)
  rooms.set(pin, room)
  await writeState(room)
  return { gameId: room.gameId, pin, deckTitle: room.deckTitle, source, config }
}

/** What a phone sees before joining. */
export async function getVocabLiveInfo(pin: string) {
  const room = await requireRoom(pin)
  return {
    pin: room.pin,
    source: room.source,
    deckTitle: room.deckTitle,
    mode: room.config.mode,
    phase: room.phase,
    playerCount: room.players.size,
    maxPlayers: room.config.maxPlayers,
    locked: room.locked,
    lateJoin: room.config.allowLateJoin,
    classMode: room.groupName ? { groupName: room.groupName } : null
  }
}

/** A student (or a guest, outside class mode) joins by PIN; a signed-in student who rejoins gets their seat back. */
export async function joinVocabLiveGame(pin: string, nickname: string, user: { id: string, name?: string | null, avatarUrl?: string | null } | null, avatarId?: unknown) {
  const room = await requireRoom(pin)
  if (room.phase === 'FINISHED') throw createError({ statusCode: 400, message: 'This game has already finished' })

  if (user) {
    if (room.kickedUserIds.has(user.id)) throw createError({ statusCode: 403, message: 'The teacher removed you from this game' })
    for (const existing of room.players.values()) {
      if (existing.userId === user.id) {
        if (!room.config.groupId && nickname.trim()) existing.name = nickname.replace(/\s+/g, ' ').trim().slice(0, 30)
        if (isLiveAvatar(avatarId)) existing.avatar = avatarId
        await commit(room)
        return { pin: room.pin, playerId: existing.id, token: existing.token, name: existing.name }
      }
    }
  }
  if (room.config.groupId) {
    if (!user) throw createError({ statusCode: 401, message: `This game is for ${room.groupName ?? 'one group'}: sign in to join` })
    const [m] = await useDb().select({ id: classMembers.userId }).from(classMembers)
      .where(and(eq(classMembers.groupId, room.config.groupId), eq(classMembers.userId, user.id))).limit(1)
    if (!m) throw createError({ statusCode: 403, message: `This game is only for ${room.groupName ?? 'one group'}'s students` })
  }
  if (room.locked) throw createError({ statusCode: 423, message: 'The teacher has locked this game' })
  if (room.phase !== 'LOBBY' && !room.config.allowLateJoin) throw createError({ statusCode: 400, message: 'This game has already started' })
  if (room.players.size >= room.config.maxPlayers) throw createError({ statusCode: 400, message: `The game is full (${room.config.maxPlayers} players)` })

  const name = room.config.groupId
    ? (user?.name?.trim() || nickname.trim() || 'Student').slice(0, 30)
    : (nickname.replace(/\s+/g, ' ').trim().slice(0, 30) || user?.name?.trim().slice(0, 30) || '')
  if (!name) throw createError({ statusCode: 400, message: 'Enter your name to join' })
  if (!room.config.groupId && [...room.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase())) {
    throw createError({ statusCode: 409, message: 'Someone already has that name: pick another' })
  }

  const player: LivePlayer = {
    id: randomUUID(), token: randomBytes(16).toString('hex'), userId: user?.id ?? null, name, avatarUrl: user?.avatarUrl ?? null,
    avatar: isLiveAvatar(avatarId) ? avatarId : randomLiveAvatar(),
    teamId: null, score: 0, streak: 0, bestStreak: 0, correct: 0, wrong: 0, xpAwarded: 0, joinedAt: Date.now(), answers: [], lastRank: null
  }
  room.players.set(player.id, player)
  if (isTeamMode(room)) {
    if (room.phase === 'LOBBY') syncTeams(room)
    else {
      // Joining a game in play: into the smallest team (a relay team is dealt again to include them).
      player.teamId = smallestTeam(room)?.id ?? null
      if (room.config.mode === 'RELAY' && player.teamId) {
        const team = room.relayTeams.get(player.teamId) ?? newRelayTeam(player.teamId, [])
        team.memberIds.push(player.id)
        room.relayTeams.set(team.id, team)
        if (!team.waitingNext) dealRelayRound(room, team, team.question?.cardId)
      }
    }
  }
  await commit(room, true)
  return { pin: room.pin, playerId: player.id, token: player.token, name: player.name }
}

/** In "students choose" team games: a player picks their team in the lobby. */
export async function chooseVocabLiveTeam(pin: string, body: { playerId?: string, token?: string, teamId?: string }) {
  const room = await requireRoom(pin)
  const player = room.players.get(String(body.playerId ?? ''))
  if (!player || player.token !== String(body.token ?? '')) throw createError({ statusCode: 401, message: 'Invalid player session' })
  if (room.phase !== 'LOBBY' || room.config.teamSetup !== 'CHOOSE' || !isTeamMode(room)) throw createError({ statusCode: 400, message: 'Teams cannot be chosen now' })
  const team = teamOf(room, String(body.teamId ?? ''))
  if (!team) throw createError({ statusCode: 400, message: 'Pick a team' })
  player.teamId = team.id
  await commit(room)
  return { ok: true }
}

/** A player picks another avatar (any time before the game ends). */
export async function setVocabLiveAvatar(pin: string, body: { playerId?: string, token?: string, avatar?: string }) {
  const room = await requireRoom(pin)
  const player = room.players.get(String(body.playerId ?? ''))
  if (!player || player.token !== String(body.token ?? '')) throw createError({ statusCode: 401, message: 'Invalid player session' })
  if (!isLiveAvatar(body.avatar)) throw createError({ statusCode: 400, message: 'Pick one of the avatars' })
  if (room.phase === 'FINISHED') return { ok: false }
  player.avatar = body.avatar
  await commit(room)
  return { ok: true, avatar: player.avatar }
}

/** Registers a host or player SSE stream and pushes their first snapshot. */
export async function attachVocabLiveStream(
  pin: string,
  opts: { role: 'host', hostUserId: string, hostRole: string } | { role: 'player', playerId: string, token: string },
  stream: LiveStream
) {
  const room = await requireRoom(pin)
  if (opts.role === 'host') {
    if (room.hostId !== opts.hostUserId && opts.hostRole !== 'admin') throw createError({ statusCode: 403, message: 'Only the host teacher can control this room' })
    room.hostStreams.add(stream)
    void stream.push(JSON.stringify({ type: 'state', state: buildHostState(room) })).catch(() => {})
    return () => { room.hostStreams.delete(stream) }
  }
  const player = room.players.get(opts.playerId)
  if (!player || player.token !== opts.token) throw createError({ statusCode: 401, message: 'Invalid player session' })
  let set = room.playerStreams.get(player.id)
  const wasOffline = !set?.size
  if (!set) {
    set = new Set()
    room.playerStreams.set(player.id, set)
  }
  set.add(stream)
  void stream.push(JSON.stringify({ type: 'state', state: buildPlayerState(room, player.id) })).catch(() => {})
  // The host sees who is connected.
  if (wasOffline) void pushTo(room, [])
  return () => {
    const s = room.playerStreams.get(player.id)
    if (!s) return
    s.delete(stream)
    if (s.size) return
    room.playerStreams.delete(player.id)
    void pushTo(room, [])
    // A relay player who drops while holding the right answer: their team gets new cards (if they stay away).
    if (room.config.mode === 'RELAY' && room.phase === 'RELAY_RACING') {
      setTimeout(() => {
        if (connected(room, player.id) || room.phase !== 'RELAY_RACING') return
        const team = player.teamId ? room.relayTeams.get(player.teamId) : null
        if (team && team.holderId === player.id && !team.waitingNext) {
          dealRelayRound(room, team, team.question?.cardId)
          void pushTo(room, team.memberIds)
        }
      }, 5000)
    }
  }
}

// ---------- the host's controls ----------

function resetScores(room: LiveRoom) {
  room.wordStats.clear()
  room.winnerTeamId = null
  room.roundAnswers.clear()
  room.relayTeams.clear()
  room.totalPausedMs = 0
  for (const p of room.players.values()) {
    Object.assign(p, { score: 0, streak: 0, bestStreak: 0, correct: 0, wrong: 0, xpAwarded: 0, answers: [], lastRank: null })
  }
}

async function startGame(room: LiveRoom) {
  if (room.phase !== 'LOBBY') return
  if (!room.players.size) throw createError({ statusCode: 400, message: 'Wait for at least one student to join first' })
  resetScores(room)
  syncTeams(room)
  placeUnassigned(room)
  room.startedAt = Date.now()
  room.gameEndsAt = room.config.gameMinutes > 0 && room.config.mode !== 'RELAY' ? room.startedAt + room.config.gameMinutes * 60_000 : 0
  await useDb().update(vocabLiveGames).set({ status: 'PLAYING', playerCount: room.players.size, startedAt: new Date(room.startedAt) })
    .where(eq(vocabLiveGames.id, room.gameId)).catch(() => {})

  if (room.config.mode === 'RELAY') {
    for (const t of room.teams) {
      const memberIds = membersOf(room, t.id).map(p => p.id)
      if (!memberIds.length) continue
      const team = newRelayTeam(t.id, memberIds)
      dealRelayRound(room, team)
      room.relayTeams.set(t.id, team)
    }
    setPhase(room, 'RELAY_RACING', relayPhaseMs(room.config))
    return
  }
  if (isGrammar(room)) {
    // The topic's questions in its own order (the rule builds up game by game).
    room.questions = []
    room.grammarQuestions = grammarSelection(room.grammarPool, room.config.grammarTypes).slice(0, room.config.questionCount)
      .map((q, idx) => ({ index: idx, source: q, seconds: grammarLiveSeconds(q.type, room.config.timePerQuestion) }))
  } else {
    const picked = shuffleList(room.cards).slice(0, room.config.questionCount)
    room.questions = picked.map((c, idx) => buildLiveQuestion(c, room.cards, room.config.promptType, room.config.locale, idx))
  }
  for (const p of room.players.values()) p.lastRank = null
  await goToQuestion(room, 0)
}

/** "Next": skips the countdown, shows the answer, or moves on — whichever comes next. */
async function stepForward(room: LiveRoom) {
  if (room.paused) resumeGame(room)
  if (room.phase === 'COUNTDOWN') beginQuestion(room, room.questionIndex)
  else if (room.phase === 'QUESTION') revealQuestion(room)
  else if (room.phase === 'REVEAL') await afterReveal(room)
  else if (room.phase === 'LEADERBOARD') await goToQuestion(room, room.questionIndex + 1)
}

/** Settings changed by the host: anything in the lobby; pacing and the door while playing. */
function updateConfig(room: LiveRoom, raw: Partial<VocabLiveConfig>) {
  const inLobby = room.phase === 'LOBBY'
  const allowed = inLobby ? raw : Object.fromEntries(Object.entries(raw ?? {}).filter(([k]) => (LIVE_CONFIG_IN_GAME as string[]).includes(k)))
  const before = room.config
  const next = roomConfig(room, { ...before, ...allowed, groupId: before.groupId }, before)
  room.config = next
  if (inLobby) {
    if (next.mode !== before.mode || next.teamSetup !== before.teamSetup || next.teamSize !== before.teamSize || next.teamCount !== before.teamCount) syncTeams(room)
    return
  }
  // Going on by itself switched on or off where the game is waiting.
  if ((room.phase === 'REVEAL' || room.phase === 'LEADERBOARD') && next.autoAdvance !== before.autoAdvance && !room.paused) {
    const ms = next.autoAdvance ? (room.phase === 'LEADERBOARD' ? Math.max(LEADERBOARD_MIN_MS, next.revealSeconds * 1000) : next.revealSeconds * 1000) : 0
    room.phaseSeq++
    room.phaseEndsAt = ms ? Date.now() + ms : 0
    room.phaseDurationMs = ms
    armPhaseTimer(room)
  }
  if (next.gameMinutes !== before.gameMinutes && room.startedAt && next.mode !== 'RELAY') {
    room.gameEndsAt = next.gameMinutes > 0 ? room.startedAt + next.gameMinutes * 60_000 + room.totalPausedMs : 0
  }
}

/**
 * Host controls: start, next, reveal, pause, resume, add_time, finish, play_again, kick, lock, unlock,
 * balance_teams (shuffle_teams), fill_teams, move_player, rename_team, update_config.
 */
export async function hostActionVocabLive(
  pin: string,
  host: { id: string, role: string },
  body: { action?: string, playerId?: string, playerIds?: string[], teamId?: string | null, name?: string, emoji?: string, seconds?: number, config?: Partial<VocabLiveConfig> }
) {
  const room = await requireRoom(pin)
  if (room.hostId !== host.id && host.role !== 'admin') throw createError({ statusCode: 403, message: 'Only the host teacher can control this room' })
  const action = String(body.action ?? '')
  const lobbyOnly = () => {
    if (room.phase !== 'LOBBY') throw createError({ statusCode: 400, message: 'Teams can only be changed in the lobby' })
  }

  switch (action) {
    case 'start': await startGame(room); break
    case 'next':
    case 'skip': await stepForward(room); break
    case 'reveal': if (room.phase === 'QUESTION') revealQuestion(room); break
    case 'pause': pauseGame(room); break
    case 'resume': resumeGame(room); break
    case 'add_time': addTime(room, Number(body.seconds ?? 10)); break
    case 'finish': await finishLiveGame(room); return { ok: true }
    case 'lock': room.locked = true; break
    case 'unlock': room.locked = false; break
    case 'update_config': updateConfig(room, body.config ?? {}); break
    case 'shuffle_teams':
    case 'balance_teams': lobbyOnly(); balanceTeams(room); break
    case 'fill_teams': lobbyOnly(); placeUnassigned(room); break
    case 'move_player': {
      lobbyOnly()
      const team = body.teamId ? teamOf(room, String(body.teamId)) : null
      if (body.teamId && !team) throw createError({ statusCode: 400, message: 'Team not found' })
      const ids = Array.isArray(body.playerIds) ? body.playerIds.map(String) : [String(body.playerId ?? '')]
      for (const id of ids.slice(0, 200)) {
        const p = room.players.get(id)
        if (p) p.teamId = team?.id ?? null
      }
      break
    }
    case 'rename_team': {
      const team = teamOf(room, String(body.teamId ?? ''))
      if (!team) throw createError({ statusCode: 404, message: 'Team not found' })
      const name = String(body.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24)
      if (name) team.name = name
      const emoji = String(body.emoji ?? '').trim()
      if (emoji && [...emoji].length <= 4) team.emoji = emoji
      break
    }
    case 'add_team': {
      lobbyOnly()
      if (room.teams.length >= TEAM_PALETTE.length) throw createError({ statusCode: 400, message: `At most ${TEAM_PALETTE.length} teams` })
      room.config = { ...room.config, teamCount: room.teams.length + 1, teamSetup: room.config.teamSetup === 'BY_SIZE' ? 'BY_COUNT' : room.config.teamSetup }
      const t = newTeam(room)
      if (t) room.teams.push(t)
      break
    }
    case 'remove_team': {
      lobbyOnly()
      if (room.teams.length <= 2) throw createError({ statusCode: 400, message: 'A team game needs at least 2 teams' })
      const id = String(body.teamId ?? '')
      room.teams = room.teams.filter(t => t.id !== id)
      for (const p of room.players.values()) if (p.teamId === id) p.teamId = null
      room.config = { ...room.config, teamCount: room.teams.length, teamSetup: room.config.teamSetup === 'BY_SIZE' ? 'BY_COUNT' : room.config.teamSetup }
      if (room.config.teamSetup === 'BY_COUNT') placeUnassigned(room)
      break
    }
    case 'kick': {
      const pid = String(body.playerId ?? '')
      const p = room.players.get(pid)
      if (!p) break
      if (p.userId) room.kickedUserIds.add(p.userId)
      room.players.delete(pid)
      room.roundAnswers.delete(pid)
      if (room.config.mode === 'RELAY') leaveRelayTeam(room, pid)
      const streams = room.playerStreams.get(pid)
      if (streams) {
        const msg = JSON.stringify({ type: 'state', state: { kicked: true, phase: 'FINISHED' } })
        await Promise.all([...streams].map(s => s.push(msg).catch(() => {})))
        room.playerStreams.delete(pid)
      }
      if (room.phase === 'LOBBY') syncTeams(room)
      break
    }
    case 'play_again': {
      clearRoomTimers(room)
      resetScores(room)
      room.questions = []
      room.grammarQuestions = []
      room.questionIndex = 0
      room.phase = 'LOBBY'
      room.phaseSeq++
      room.phaseEndsAt = 0
      room.paused = false
      room.locked = false
      room.startedAt = null
      room.finishedAt = null
      room.gameEndsAt = 0
      // The same teams stay (hand-made ones included); only gaps are filled.
      syncTeams(room)
      const [rematch] = await useDb().insert(vocabLiveGames).values({
        pin: room.pin, deckId: room.deckId, grammarTopicId: room.grammarTopicId, hostId: room.hostId, mode: room.config.mode, promptType: room.config.promptType,
        status: 'LOBBY', config: room.config, groupId: room.config.groupId
      }).returning({ id: vocabLiveGames.id }).catch(() => [null])
      if (rematch?.id) room.gameId = rematch.id
      break
    }
    default: throw createError({ statusCode: 400, message: 'Unknown action' })
  }
  if (room.phase !== 'FINISHED') await commit(room, true)
  return { ok: true }
}

// ---------- answers ----------

/** Everyone connected has answered: show the answer at once (else tell this player it is in). */
async function afterAnswer(room: LiveRoom, player: LivePlayer) {
  const online = [...room.players.keys()].filter(pid => connected(room, pid))
  const expected = online.length || room.players.size
  if (room.roundAnswers.size >= expected && expected > 0) {
    revealQuestion(room)
    await commit(room, true)
  } else {
    await pushTo(room, [player.id])
    saveSoon(room)
  }
}

/**
 * A grammar answer, marked like practice. Right: points for speed and streak. Partly right (some gaps,
 * some pairs): that share of the points, but the streak stops.
 */
async function answerGrammar(room: LiveRoom, player: LivePlayer, answer: unknown) {
  const g = room.grammarQuestions[room.questionIndex]
  if (!g) return { ok: false }
  const size = JSON.stringify(answer ?? null).length
  if (size > 20_000) throw createError({ statusCode: 400, message: 'Answer too long' })
  const elapsedMs = Math.max(0, Date.now() - room.questionStartedAt - room.questionPausedMs)
  const grade = gradeLmsQuestion(g.source, answer)
  const correct = grade.isCorrect
  recordWordStat(room, player, g.source.id, correct)
  if (correct) {
    player.correct++
    player.streak++
    player.bestStreak = Math.max(player.bestStreak, player.streak)
  } else {
    player.wrong++
    if (!room.config.safeStreak) player.streak = 0
  }
  const share = grade.max ? grade.earned / grade.max : 0
  const full = scoreLiveAnswer({
    scoring: room.config.scoring,
    correct: correct || share > 0,
    elapsedMs,
    timeLimitMs: room.phaseDurationMs || g.seconds * 1000,
    streak: correct ? player.streak : 0,
    double: isDoubleQuestion(room.config.scoring, room.questionIndex, questionTotal(room))
  })
  const points = correct ? full : Math.round(full * share)
  player.score += points
  const choices = grammarLiveChoices(g.source)
  const optionIndex = choices ? choices.findIndex(c => c.value === String(answer ?? '').trim().toUpperCase()) : -1
  room.roundAnswers.set(player.id, { optionIndex, correct, points, elapsedMs, answer, grade })
  await afterAnswer(room, player)
  return { ok: true }
}

/** A player's answer: a tile in Classic and Team Battle, a card on their phone in Relay, any answer to a grammar question. */
export async function submitVocabLiveAnswer(
  pin: string,
  body: { playerId?: string, token?: string, optionIndex?: number, optionText?: string, roundId?: number, answer?: unknown }
) {
  const room = await requireRoom(pin)
  const player = room.players.get(String(body.playerId ?? ''))
  if (!player || player.token !== String(body.token ?? '')) throw createError({ statusCode: 401, message: 'Invalid player session' })
  if (room.paused) return { ok: false, paused: true }

  if (room.config.mode === 'RELAY') {
    if (room.phase !== 'RELAY_RACING') return { ok: false }
    const team = player.teamId ? room.relayTeams.get(player.teamId) : null
    if (!team || !team.question || team.waitingNext) return { ok: false }
    if (body.roundId !== undefined && Number(body.roundId) !== team.roundId) return { ok: false }
    const picked = String(body.optionText ?? '').trim()
    if (!picked || !(team.playerOptions[player.id] ?? []).includes(picked)) return { ok: false }
    const q = team.question
    const correct = picked.toLowerCase() === q.correctText.toLowerCase()
    recordWordStat(room, player, q.cardId, correct)
    if (correct) {
      player.correct++
      player.score += 100
      player.streak++
      player.bestStreak = Math.max(player.bestStreak, player.streak)
      team.score++
      team.streak++
      team.bestStreak = Math.max(team.bestStreak, team.streak)
      team.lastEvent = { type: 'correct', byName: player.name, answer: picked, correctText: q.correctText, at: Date.now() }
      if (room.config.relayGoal === 'TARGET' && team.score >= room.config.relayTarget) {
        room.winnerTeamId = team.id
        await finishLiveGame(room)
        return { ok: true, correct: true, finished: true }
      }
      dealRelayRound(room, team, q.cardId)
      await pushTo(room, team.memberIds)
      saveSoon(room)
      return { ok: true, correct: true }
    }
    // A wrong card: the right answer shows for a moment, the team loses a point (or all), then new cards.
    player.wrong++
    if (!room.config.safeStreak) player.streak = 0
    team.mistakes++
    team.streak = 0
    team.score = room.config.relayResetOnWrong ? 0 : Math.max(0, team.score - 1)
    team.waitingNext = true
    team.lastEvent = { type: 'wrong', byName: player.name, answer: picked, correctText: q.correctText, at: Date.now() }
    await pushTo(room, team.memberIds)
    room.relayTimers.set(team.id, setTimeout(() => {
      room.relayTimers.delete(team.id)
      if (room.phase !== 'RELAY_RACING') return
      dealRelayRound(room, team, q.cardId)
      void pushTo(room, team.memberIds)
      saveSoon(room)
    }, 1600))
    saveSoon(room)
    return { ok: true, correct: false }
  }

  if (room.phase !== 'QUESTION') return { ok: false }
  if (room.roundAnswers.has(player.id)) return { ok: true, alreadyAnswered: true }
  if (isGrammar(room)) return answerGrammar(room, player, body.answer)
  const q = room.questions[room.questionIndex]
  if (!q) return { ok: false }
  const optIdx = Number(body.optionIndex)
  if (!Number.isInteger(optIdx) || optIdx < 0 || optIdx >= q.options.length) throw createError({ statusCode: 400, message: 'Invalid option' })

  const elapsedMs = Math.max(0, Date.now() - room.questionStartedAt - room.questionPausedMs)
  const correct = optIdx === q.correctIndex
  recordWordStat(room, player, q.cardId, correct)
  if (correct) {
    player.correct++
    player.streak++
    player.bestStreak = Math.max(player.bestStreak, player.streak)
  } else {
    player.wrong++
    if (!room.config.safeStreak) player.streak = 0
  }
  const points = scoreLiveAnswer({
    scoring: room.config.scoring,
    correct,
    elapsedMs,
    timeLimitMs: room.phaseDurationMs || room.config.timePerQuestion * 1000,
    streak: player.streak,
    double: isDoubleQuestion(room.config.scoring, room.questionIndex, questionTotal(room))
  })
  player.score += points
  room.roundAnswers.set(player.id, { optionIndex: optIdx, correct, points, elapsedMs })
  await afterAnswer(room, player)
  return { ok: true }
}

// ---------- after the game ----------

interface FinishedSummary {
  players?: Array<{ rank: number, name: string, userId: string | null, team: string | null, score: number, correct: number, wrong: number, accuracy: number, bestStreak: number, xp: number }>
  words?: Array<LiveWordStat>
  deckTitle?: string
  groupName?: string | null
  [k: string]: unknown
}

/** A finished game of the host's (or any, for an admin). */
async function requireHostGame(host: { id: string, role: string }, gameId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(gameId)) throw createError({ statusCode: 404, message: 'Game not found' })
  const [row] = await useDb().select().from(vocabLiveGames).where(eq(vocabLiveGames.id, gameId)).limit(1)
  if (!row || (row.hostId !== host.id && host.role !== 'admin')) throw createError({ statusCode: 404, message: 'Game not found' })
  if (row.status !== 'FINISHED' || !row.summary) throw createError({ statusCode: 400, message: 'The game has not finished yet' })
  return { ...row, summary: row.summary as FinishedSummary }
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '')
  return /[",\n;]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, '\'$1').replace(/"/g, '""')}"` : s
}

/** A finished game's results as CSV: one row per player, then the words. */
export async function liveGameResultsCsv(host: { id: string, role: string }, gameId: string) {
  const g = await requireHostGame(host, gameId)
  const lines = [['Rank', 'Name', 'Team', 'Score', 'Correct', 'Wrong', 'Accuracy %', 'Best streak', 'XP'].join(',')]
  for (const p of g.summary.players ?? []) lines.push([p.rank, p.name, p.team ?? '', p.score, p.correct, p.wrong, p.accuracy, p.bestStreak, p.xp].map(csvCell).join(','))
  lines.push('', ['Word', 'Meaning', 'Correct', 'Wrong', 'Accuracy %'].join(','))
  for (const w of [...(g.summary.words ?? [])].sort((a, b) => a.accuracy - b.accuracy)) lines.push([w.term, w.translation, w.correct, w.wrong, w.accuracy].map(csvCell).join(','))
  const day = (g.finishedAt ?? g.createdAt).toISOString().slice(0, 10)
  const title = String(g.summary.deckTitle ?? 'live-game').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'live-game'
  return { csv: `\uFEFF${lines.join('\n')}\n`, filename: `${title}-${day}.csv` }
}

/**
 * The words a class got wrong in a finished game, as a new deck to practise (set to the game's
 * group in class mode, or to the groups chosen).
 */
export async function practiceDeckFromGame(host: { id: string, role: string }, gameId: string, body: { groupIds?: string[] } = {}) {
  const g = await requireHostGame(host, gameId)
  const missed = (g.summary.words ?? []).filter(w => w.wrong > 0).sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong)
  if (!g.deckId) throw createError({ statusCode: 400, message: 'Only a vocabulary game makes a practice deck' })
  if (!missed.length) throw createError({ statusCode: 400, message: 'No word was missed in this game' })
  const db = useDb()
  const [deck] = await db.select().from(vocabDecks).where(eq(vocabDecks.id, g.deckId)).limit(1)
  if (!deck) throw createError({ statusCode: 404, message: 'The deck was removed' })
  const cards = await db.select().from(vocabCards).where(and(eq(vocabCards.deckId, deck.id), inArray(vocabCards.id, missed.map(w => w.cardId))))
  if (!cards.length) throw createError({ statusCode: 400, message: 'The missed words were removed from the deck' })
  const order = new Map(missed.map((w, i) => [w.cardId, i]))
  cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  const day = (g.finishedAt ?? new Date()).toISOString().slice(0, 10)
  const [created] = await db.insert(vocabDecks).values({
    teacherId: host.id,
    title: `${deck.title} · review ${day}`.slice(0, 120),
    description: `The words missed most in the live game on ${day}.`,
    category: deck.category,
    topic: deck.topic,
    level: deck.level
  }).returning({ id: vocabDecks.id })
  await db.insert(vocabCards).values(cards.map((c, i) => ({
    deckId: created!.id, position: i + 1, term: c.term, partOfSpeech: c.partOfSpeech, ipa: c.ipa, definition: c.definition,
    example: c.example, translationUz: c.translationUz, translationRu: c.translationRu
  })))
  const wanted = [...new Set([...(body.groupIds ?? []), ...(g.groupId ? [g.groupId] : [])])].filter(id => /^[0-9a-f-]{36}$/i.test(id))
  let groups: string[] = []
  if (wanted.length) {
    const mine = await db.select().from(classGroups).where(and(inArray(classGroups.id, wanted), eq(classGroups.teacherId, host.id), eq(classGroups.archived, false)))
    groups = mine.map(r => r.id)
    // The review deck is set to the class as homework, due in a week.
    const due = new Date(Date.now() + 7 * 86_400_000)
    for (const group of mine) {
      await createGroupWork(host, group, [{ kind: 'DECK', deckId: created!.id, grammarTopicId: null, testId: null, skill: null, partNumber: null, taskId: null, exerciseId: null, title: `${deck.title} · review ${day}`.slice(0, 120), slug: null }], due, null)
    }
  }
  return { deckId: created!.id, cards: cards.length, groups: groups.length }
}

/** A group's finished class-mode games, newest first, with each student's result. */
export async function classLiveGames(groupId: string) {
  const rows = await useDb().select({
    id: vocabLiveGames.id, mode: vocabLiveGames.mode, playerCount: vocabLiveGames.playerCount, summary: vocabLiveGames.summary,
    finishedAt: vocabLiveGames.finishedAt, deckTitle: sql<string>`coalesce(${vocabDecks.title}, ${grammarTopics.title}, '')`,
    grammarTopicId: vocabLiveGames.grammarTopicId
  }).from(vocabLiveGames)
    .leftJoin(vocabDecks, eq(vocabDecks.id, vocabLiveGames.deckId))
    .leftJoin(grammarTopics, eq(grammarTopics.id, vocabLiveGames.grammarTopicId))
    .where(and(eq(vocabLiveGames.groupId, groupId), eq(vocabLiveGames.status, 'FINISHED')))
    .orderBy(desc(vocabLiveGames.finishedAt)).limit(30)
  return rows.map((r) => {
    const s = (r.summary ?? {}) as FinishedSummary
    const players = s.players ?? []
    const avg = players.length ? Math.round(players.reduce((a, p) => a + p.accuracy, 0) / players.length) : null
    return { id: r.id, mode: r.mode, source: (r.grammarTopicId ? 'GRAMMAR' : 'DECK') as LiveSource, deckTitle: r.deckTitle, playerCount: r.playerCount, finishedAt: r.finishedAt, averageAccuracy: avg, players, hardestWords: (s.hardestWords ?? []) as LiveWordStat[] }
  })
}

/** Recent games of a teacher (or of one deck, or one grammar topic). */
export async function listVocabLiveHistory(host: { id: string, role: string }, deckId?: string, grammarTopicId?: string) {
  const db = useDb()
  const uuid = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v)
  const of = uuid(deckId) ? eq(vocabLiveGames.deckId, deckId!) : uuid(grammarTopicId) ? eq(vocabLiveGames.grammarTopicId, grammarTopicId!) : null
  const cond = of
    ? (host.role === 'admin' ? of : and(of, eq(vocabLiveGames.hostId, host.id)))
    : eq(vocabLiveGames.hostId, host.id)
  return db.select({
    id: vocabLiveGames.id,
    pin: vocabLiveGames.pin,
    deckId: vocabLiveGames.deckId,
    grammarTopicId: vocabLiveGames.grammarTopicId,
    deckTitle: sql<string>`coalesce(${vocabDecks.title}, ${grammarTopics.title}, '')`,
    mode: vocabLiveGames.mode,
    promptType: vocabLiveGames.promptType,
    status: vocabLiveGames.status,
    playerCount: vocabLiveGames.playerCount,
    summary: vocabLiveGames.summary,
    groupId: vocabLiveGames.groupId,
    finishedAt: vocabLiveGames.finishedAt,
    createdAt: vocabLiveGames.createdAt
  }).from(vocabLiveGames)
    .leftJoin(vocabDecks, eq(vocabDecks.id, vocabLiveGames.deckId))
    .leftJoin(grammarTopics, eq(grammarTopics.id, vocabLiveGames.grammarTopicId))
    .where(cond)
    .orderBy(desc(vocabLiveGames.createdAt))
    .limit(20)
}
