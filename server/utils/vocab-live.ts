import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { and, asc, desc, eq } from 'drizzle-orm'
import { vocabCards, vocabDecks, vocabLiveGames } from '../database/schema'
import {
  DEFAULT_VOCAB_LIVE_CONFIG,
  TEAM_PALETTE,
  VOCAB_LIVE_MODES,
  VOCAB_LIVE_PROMPTS,
  assignBalancedTeams,
  buildLiveQuestion,
  distributeRelayOptions,
  localMeaningOf,
  scoreKahootAnswer,
  shuffleList,
  summarizeHardestWords,
  type LiveCardSource,
  type LiveQuestion,
  type LiveWordStat,
  type VocabLiveConfig,
  type VocabLiveMode,
  type VocabLivePrompt
} from '../../shared/utils/vocab-live'

export interface LiveStream {
  push: (message: string) => Promise<void>
}

export type LivePhase = 'LOBBY' | 'QUESTION' | 'REVEAL' | 'RELAY_RACING' | 'FINISHED'

interface LivePlayer {
  id: string
  token: string
  userId: string | null
  name: string
  avatarUrl: string | null
  teamId: string | null
  score: number
  streak: number
  bestStreak: number
  correct: number
  wrong: number
  xpAwarded: number
  joinedAt: number
}

interface RoundAnswer {
  optionIndex: number
  correct: boolean
  points: number
  elapsedMs: number
}

interface RelayTeamState {
  id: string
  name: string
  emoji: string
  color: string
  memberIds: string[]
  score: number
  streak: number
  bestStreak: number
  mistakes: number
  roundId: number
  question: LiveQuestion | null
  playerOptions: Record<string, string[]>
  lastEvent: { type: 'correct' | 'wrong', byName: string, answer: string, correctText: string, at: number } | null
  waitingNext: boolean
  nextTimer: ReturnType<typeof setTimeout> | null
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
  deckId: string
  deckTitle: string
  hostId: string
  config: VocabLiveConfig
  cards: LiveCardSource[]
  phase: LivePhase
  players: Map<string, LivePlayer>
  questions: LiveQuestion[]
  questionIndex: number
  questionStartedAt: number
  questionEndsAt: number
  roundAnswers: Map<string, RoundAnswer>
  roundTimer: ReturnType<typeof setTimeout> | null
  relayTeams: Map<string, RelayTeamState>
  winnerTeamId: string | null
  wordStats: Map<string, WordTally>
  hostStreams: Set<LiveStream>
  playerStreams: Map<string, Set<LiveStream>>
  startedAt: Date | null
  finishedAt: Date | null
  lastActivityAt: number
}

const ROOM_TTL_MS = 3 * 60 * 60 * 1000
const rooms = new Map<string, LiveRoom>()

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
  if (room.roundTimer) {
    clearTimeout(room.roundTimer)
    room.roundTimer = null
  }
  for (const team of room.relayTeams.values()) {
    if (team.nextTimer) {
      clearTimeout(team.nextTimer)
      team.nextTimer = null
    }
  }
}

function generatePin(): string {
  for (let i = 0; i < 40; i++) {
    const pin = String(randomInt(100000, 1000000))
    if (!rooms.has(pin)) return pin
  }
  return String(randomInt(100000, 1000000))
}

function teamMeta(teamId: string | null) {
  if (!teamId) return null
  return TEAM_PALETTE.find(t => t.id === teamId) ?? null
}

function normalizeConfig(raw: Partial<VocabLiveConfig>, cardCount: number): VocabLiveConfig {
  const mode: VocabLiveMode = VOCAB_LIVE_MODES.includes(raw.mode as VocabLiveMode)
    ? raw.mode as VocabLiveMode
    : DEFAULT_VOCAB_LIVE_CONFIG.mode
  const promptType: VocabLivePrompt = VOCAB_LIVE_PROMPTS.includes(raw.promptType as VocabLivePrompt)
    ? raw.promptType as VocabLivePrompt
    : DEFAULT_VOCAB_LIVE_CONFIG.promptType
  const locale = raw.locale === 'ru' || raw.locale === 'en' ? raw.locale : 'uz'
  const questionCount = Math.max(4, Math.min(Math.max(4, cardCount), Math.round(Number(raw.questionCount) || DEFAULT_VOCAB_LIVE_CONFIG.questionCount)))
  const timePerQuestion = Math.max(5, Math.min(60, Math.round(Number(raw.timePerQuestion) || DEFAULT_VOCAB_LIVE_CONFIG.timePerQuestion)))
  const teamSize = Math.max(2, Math.min(6, Math.round(Number(raw.teamSize) || DEFAULT_VOCAB_LIVE_CONFIG.teamSize)))
  const relayTarget = Math.max(5, Math.min(25, Math.round(Number(raw.relayTarget) || DEFAULT_VOCAB_LIVE_CONFIG.relayTarget)))
  const relayResetOnWrong = !!raw.relayResetOnWrong
  return { mode, promptType, questionCount, timePerQuestion, teamSize, relayTarget, relayResetOnWrong, locale }
}

function rankedPlayers(room: LiveRoom) {
  return [...room.players.values()]
    .sort((a, b) => b.score - a.score || b.correct - a.correct || a.wrong - b.wrong || a.joinedAt - b.joinedAt)
    .map((p, i) => ({
      id: p.id,
      name: p.name,
      avatarUrl: p.avatarUrl,
      teamId: p.teamId,
      team: teamMeta(p.teamId),
      score: p.score,
      streak: p.streak,
      bestStreak: p.bestStreak,
      correct: p.correct,
      wrong: p.wrong,
      xpAwarded: p.xpAwarded,
      rank: i + 1
    }))
}

function teamStandings(room: LiveRoom) {
  if (room.config.mode === 'RELAY') {
    return [...room.relayTeams.values()]
      .map(t => ({
        id: t.id,
        name: t.name,
        emoji: t.emoji,
        color: t.color,
        score: t.score,
        target: room.config.relayTarget,
        streak: t.streak,
        bestStreak: t.bestStreak,
        mistakes: t.mistakes,
        memberCount: t.memberIds.length,
        members: t.memberIds.map(id => room.players.get(id)?.name).filter((n): n is string => !!n),
        lastEvent: t.lastEvent,
        winner: room.winnerTeamId === t.id
      }))
      .sort((a, b) => Number(b.winner) - Number(a.winner) || b.score - a.score || a.mistakes - b.mistakes)
  }

  if (room.config.mode === 'TEAM_BATTLE') {
    const groups = new Map<string, { score: number, correct: number, members: string[] }>()
    for (const p of room.players.values()) {
      if (!p.teamId) continue
      const g = groups.get(p.teamId) ?? { score: 0, correct: 0, members: [] }
      g.score += p.score
      g.correct += p.correct
      g.members.push(p.name)
      groups.set(p.teamId, g)
    }
    return [...groups.entries()]
      .map(([id, g]) => {
        const meta = teamMeta(id)!
        return {
          id,
          name: meta.name,
          emoji: meta.emoji,
          color: meta.color,
          score: g.members.length ? Math.round(g.score / g.members.length) : 0,
          totalScore: g.score,
          correct: g.correct,
          memberCount: g.members.length,
          members: g.members
        }
      })
      .sort((a, b) => b.score - a.score || b.totalScore - a.totalScore)
  }

  return []
}

function optionCounts(room: LiveRoom): number[] {
  const q = room.questions[room.questionIndex]
  const counts = Array.from({ length: q?.options.length ?? 4 }, () => 0)
  for (const ans of room.roundAnswers.values()) {
    if (ans.optionIndex >= 0 && ans.optionIndex < counts.length) counts[ans.optionIndex]!++
  }
  return counts
}

function buildHostState(room: LiveRoom) {
  const q = room.questions[room.questionIndex] ?? null
  const standings = rankedPlayers(room)
  const teams = teamStandings(room)
  const hardestWords: LiveWordStat[] = room.phase === 'FINISHED'
    ? summarizeHardestWords([...room.wordStats.values()], 8)
    : []

  return {
    role: 'host' as const,
    gameId: room.gameId,
    pin: room.pin,
    deckId: room.deckId,
    deckTitle: room.deckTitle,
    config: room.config,
    phase: room.phase,
    playerCount: room.players.size,
    players: standings,
    teams,
    questionIndex: room.questionIndex,
    totalQuestions: room.questions.length,
    answeredCount: room.roundAnswers.size,
    questionStartedAt: room.questionStartedAt,
    questionEndsAt: room.questionEndsAt,
    serverNow: Date.now(),
    question: q && (room.phase === 'QUESTION' || room.phase === 'REVEAL')
      ? {
          index: q.index,
          promptKind: q.promptKind,
          prompt: q.prompt,
          subPrompt: q.subPrompt,
          audioTerm: q.audioTerm,
          options: q.options,
          correctIndex: room.phase === 'REVEAL' ? q.correctIndex : null,
          correctText: room.phase === 'REVEAL' ? q.correctText : null
        }
      : null,
    distribution: room.phase === 'REVEAL' ? optionCounts(room) : null,
    hardestWords
  }
}

function buildPlayerState(room: LiveRoom, playerId: string) {
  const player = room.players.get(playerId)
  if (!player) return { kicked: true, phase: 'FINISHED' as const }

  const standings = rankedPlayers(room)
  const me = standings.find(p => p.id === playerId)!
  const q = room.questions[room.questionIndex] ?? null
  const myAnswer = room.roundAnswers.get(playerId) ?? null
  const team = teamMeta(player.teamId)
  const teammates = player.teamId
    ? [...room.players.values()].filter(p => p.teamId === player.teamId).map(p => ({ id: p.id, name: p.name }))
    : []

  const relayTeam = player.teamId ? room.relayTeams.get(player.teamId) ?? null : null
  const relayQ = relayTeam?.question ?? null

  return {
    role: 'player' as const,
    pin: room.pin,
    deckTitle: room.deckTitle,
    config: room.config,
    phase: room.phase,
    playerCount: room.players.size,
    serverNow: Date.now(),
    me,
    team,
    teammates,
    teams: room.phase === 'FINISHED' || room.config.mode === 'TEAM_BATTLE' ? teamStandings(room) : [],
    podium: room.phase === 'FINISHED' ? standings.slice(0, 3) : [],
    questionIndex: room.questionIndex,
    totalQuestions: room.questions.length,
    questionEndsAt: room.questionEndsAt,
    question: q && (room.phase === 'QUESTION' || room.phase === 'REVEAL')
      ? {
          index: q.index,
          promptKind: q.promptKind,
          prompt: q.prompt,
          subPrompt: q.subPrompt,
          audioTerm: q.audioTerm,
          options: q.options,
          correctIndex: room.phase === 'REVEAL' ? q.correctIndex : null,
          correctText: room.phase === 'REVEAL' ? q.correctText : null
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
          target: room.config.relayTarget,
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
  for (const s of room.hostStreams) {
    tasks.push(s.push(hostPayload).catch(() => {}))
  }
  for (const [pid, streams] of room.playerStreams) {
    const payload = JSON.stringify({ type: 'state', state: buildPlayerState(room, pid) })
    for (const s of streams) {
      tasks.push(s.push(payload).catch(() => {}))
    }
  }
  await Promise.all(tasks)
}

async function pushToTeamAndHost(room: LiveRoom, teamId: string) {
  room.lastActivityAt = Date.now()
  const hostPayload = JSON.stringify({ type: 'state', state: buildHostState(room) })
  const tasks: Promise<unknown>[] = []
  for (const s of room.hostStreams) {
    tasks.push(s.push(hostPayload).catch(() => {}))
  }
  const team = room.relayTeams.get(teamId)
  for (const pid of team?.memberIds ?? []) {
    const streams = room.playerStreams.get(pid)
    if (!streams?.size) continue
    const payload = JSON.stringify({ type: 'state', state: buildPlayerState(room, pid) })
    for (const s of streams) tasks.push(s.push(payload).catch(() => {}))
  }
  await Promise.all(tasks)
}

function recordWordStat(room: LiveRoom, cardId: string, correct: boolean) {
  const card = room.cards.find(c => c.id === cardId)
  if (!card) return
  let entry = room.wordStats.get(cardId)
  if (!entry) {
    entry = {
      cardId,
      term: card.term,
      translation: localMeaningOf(card, room.config.locale),
      correct: 0,
      wrong: 0
    }
    room.wordStats.set(cardId, entry)
  }
  if (correct) entry.correct++
  else entry.wrong++
}

function dealRelayRound(room: LiveRoom, team: RelayTeamState, avoidCardId?: string) {
  const candidates = room.cards.length > 1 && avoidCardId
    ? room.cards.filter(c => c.id !== avoidCardId)
    : room.cards
  const card = candidates[Math.floor(Math.random() * candidates.length)]!
  const q = buildLiveQuestion(card, room.cards, room.config.promptType, room.config.locale, team.roundId)

  // Gather a broader distractor pool from the whole deck so teammates get distinct cards.
  const answerIsTerm = q.promptKind !== 'EN_TO_LOCAL'
  const allDistractors = room.cards
    .filter(c => c.id !== card.id)
    .map(c => (answerIsTerm ? c.term.trim() : localMeaningOf(c, room.config.locale)))
    .filter(Boolean)

  team.roundId++
  team.question = q
  team.waitingNext = false
  team.playerOptions = distributeRelayOptions(q.correctText, allDistractors, team.memberIds, 4)
}

function assignTeamsInLobby(room: LiveRoom) {
  if (room.config.mode === 'CLASSIC') {
    for (const p of room.players.values()) p.teamId = null
    return
  }
  const map = assignBalancedTeams([...room.players.keys()], room.config.teamSize)
  for (const [pid, tid] of map) {
    const p = room.players.get(pid)
    if (p) p.teamId = tid
  }
}

function assignSinglePlayerToSmallestTeam(room: LiveRoom, player: LivePlayer) {
  if (room.config.mode === 'CLASSIC') {
    player.teamId = null
    return
  }
  const totalPlayers = room.players.size
  const desiredTeams = totalPlayers <= 1
    ? 1
    : Math.min(TEAM_PALETTE.length, Math.max(2, Math.ceil(totalPlayers / room.config.teamSize)))
  const counts = new Map<string, number>()
  for (let i = 0; i < desiredTeams; i++) counts.set(TEAM_PALETTE[i]!.id, 0)
  for (const p of room.players.values()) {
    if (p.id === player.id || !p.teamId) continue
    if (counts.has(p.teamId)) counts.set(p.teamId, (counts.get(p.teamId) ?? 0) + 1)
  }
  let bestTeam = TEAM_PALETTE[0]!.id
  let minCount = Infinity
  for (const [tid, c] of counts) {
    if (c < minCount) {
      minCount = c
      bestTeam = tid
    }
  }
  player.teamId = bestTeam
}

function startQuestionRound(room: LiveRoom, index: number) {
  if (room.roundTimer) {
    clearTimeout(room.roundTimer)
    room.roundTimer = null
  }
  room.questionIndex = index
  room.phase = 'QUESTION'
  room.roundAnswers.clear()
  room.questionStartedAt = Date.now()
  room.questionEndsAt = room.questionStartedAt + room.config.timePerQuestion * 1000
  room.roundTimer = setTimeout(() => {
    void revealCurrentQuestion(room)
  }, room.config.timePerQuestion * 1000 + 250)
}

async function revealCurrentQuestion(room: LiveRoom) {
  if (room.phase !== 'QUESTION') return
  if (room.roundTimer) {
    clearTimeout(room.roundTimer)
    room.roundTimer = null
  }
  // Reset streak for players who did not answer before time ran out.
  for (const p of room.players.values()) {
    if (!room.roundAnswers.has(p.id)) p.streak = 0
  }
  room.phase = 'REVEAL'
  await broadcastRoom(room)
}

async function finishLiveGame(room: LiveRoom) {
  if (room.phase === 'FINISHED') return
  clearRoomTimers(room)
  room.phase = 'FINISHED'
  room.finishedAt = new Date()

  // Award XP to signed-in participants (top 3 get a small bonus on top of accuracy XP).
  const ranked = rankedPlayers(room)
  await Promise.all(ranked.map(async (r) => {
    const p = room.players.get(r.id)
    if (!p?.userId) return
    const podiumBonus = r.rank === 1 ? 15 : r.rank === 2 ? 10 : r.rank === 3 ? 5 : 0
    const xp = Math.max(5, Math.min(50, p.correct * XP.card + podiumBonus))
    const awarded = await awardXpQuietly(p.userId, 'deck', xp, `vocab-live:${room.gameId}:${p.userId}`)
    p.xpAwarded = awarded
  }))

  const hardestWords = summarizeHardestWords([...room.wordStats.values()], 8)
  const summary = {
    podium: rankedPlayers(room).slice(0, 5),
    teams: teamStandings(room),
    hardestWords
  }

  await useDb().update(vocabLiveGames).set({
    status: 'FINISHED',
    playerCount: room.players.size,
    summary,
    finishedAt: room.finishedAt
  }).where(eq(vocabLiveGames.id, room.gameId)).catch(e => console.warn('[vocab-live] failed to persist finish:', e))

  await broadcastRoom(room)
}

/** Teacher creates a new live vocabulary game room from one of their decks. */
export async function createVocabLiveGame(host: { id: string, role: string }, body: { deckId?: string } & Partial<VocabLiveConfig>) {
  gcRooms()
  const deckId = String(body.deckId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(deckId)) throw createError({ statusCode: 400, message: 'Select a vocabulary deck' })

  const db = useDb()
  const [deck] = await db.select().from(vocabDecks).where(eq(vocabDecks.id, deckId)).limit(1)
  if (!deck) throw createError({ statusCode: 404, message: 'Deck not found' })
  if (deck.teacherId !== host.id && host.role !== 'admin') {
    throw createError({ statusCode: 403, message: 'You can only host live games for your own decks' })
  }

  const cards = await db.select({
    id: vocabCards.id,
    term: vocabCards.term,
    partOfSpeech: vocabCards.partOfSpeech,
    ipa: vocabCards.ipa,
    definition: vocabCards.definition,
    translationUz: vocabCards.translationUz,
    translationRu: vocabCards.translationRu
  }).from(vocabCards).where(eq(vocabCards.deckId, deck.id)).orderBy(asc(vocabCards.position))

  if (cards.length < 4) {
    throw createError({ statusCode: 400, message: 'A deck needs at least 4 cards to start a live game' })
  }

  const config = normalizeConfig(body, cards.length)
  const pin = generatePin()

  const [created] = await db.insert(vocabLiveGames).values({
    pin,
    deckId: deck.id,
    hostId: host.id,
    mode: config.mode,
    promptType: config.promptType,
    status: 'LOBBY',
    config
  }).returning({ id: vocabLiveGames.id })

  const room: LiveRoom = {
    gameId: created!.id,
    pin,
    deckId: deck.id,
    deckTitle: deck.title,
    hostId: host.id,
    config,
    cards,
    phase: 'LOBBY',
    players: new Map(),
    questions: [],
    questionIndex: 0,
    questionStartedAt: 0,
    questionEndsAt: 0,
    roundAnswers: new Map(),
    roundTimer: null,
    relayTeams: new Map(),
    winnerTeamId: null,
    wordStats: new Map(),
    hostStreams: new Set(),
    playerStreams: new Map(),
    startedAt: null,
    finishedAt: null,
    lastActivityAt: Date.now()
  }

  rooms.set(pin, room)
  return { gameId: room.gameId, pin, deckTitle: room.deckTitle, config }
}

/** Public preview of a PIN before a student joins. */
export function getVocabLiveInfo(pin: string) {
  const room = rooms.get(pin.replace(/\s+/g, ''))
  if (!room) throw createError({ statusCode: 404, message: 'Game PIN not found or session ended' })
  return {
    pin: room.pin,
    deckTitle: room.deckTitle,
    mode: room.config.mode,
    phase: room.phase,
    playerCount: room.players.size
  }
}

/** Student or guest joins a live game room by PIN. */
export async function joinVocabLiveGame(pin: string, nickname: string, user: { id: string, name?: string | null, avatarUrl?: string | null } | null) {
  const room = rooms.get(pin.replace(/\s+/g, ''))
  if (!room) throw createError({ statusCode: 404, message: 'Game PIN not found or session ended' })
  if (room.phase === 'FINISHED') throw createError({ statusCode: 400, message: 'This game has already finished' })

  const cleanName = nickname.replace(/\s+/g, ' ').trim().slice(0, 30) || user?.name?.trim().slice(0, 30) || ''
  if (cleanName.length < 1) throw createError({ statusCode: 400, message: 'Enter your name to join' })

  // Reconnect existing logged-in user seamlessly if they refreshed their phone.
  if (user) {
    for (const existing of room.players.values()) {
      if (existing.userId === user.id) {
        existing.name = cleanName
        await broadcastRoom(room)
        return { pin: room.pin, playerId: existing.id, token: existing.token, name: existing.name }
      }
    }
  }

  if (room.phase !== 'LOBBY' && room.config.mode === 'RELAY') {
    throw createError({ statusCode: 400, message: 'This Team Relay game has already started' })
  }
  if (room.players.size >= 80) {
    throw createError({ statusCode: 400, message: 'Room is full (80 players max)' })
  }

  const player: LivePlayer = {
    id: randomUUID(),
    token: randomBytes(16).toString('hex'),
    userId: user?.id ?? null,
    name: cleanName,
    avatarUrl: user?.avatarUrl ?? null,
    teamId: null,
    score: 0,
    streak: 0,
    bestStreak: 0,
    correct: 0,
    wrong: 0,
    xpAwarded: 0,
    joinedAt: Date.now()
  }

  room.players.set(player.id, player)
  assignSinglePlayerToSmallestTeam(room, player)
  await broadcastRoom(room)

  return { pin: room.pin, playerId: player.id, token: player.token, name: player.name }
}

/** Registers a host or player SSE stream and immediately pushes their initial snapshot. */
export function attachVocabLiveStream(
  pin: string,
  opts: { role: 'host', hostUserId: string, hostRole: string } | { role: 'player', playerId: string, token: string },
  stream: LiveStream
) {
  const room = rooms.get(pin.replace(/\s+/g, ''))
  if (!room) throw createError({ statusCode: 404, message: 'Game PIN not found' })

  if (opts.role === 'host') {
    if (room.hostId !== opts.hostUserId && opts.hostRole !== 'admin') {
      throw createError({ statusCode: 403, message: 'Only the host teacher can control this room' })
    }
    room.hostStreams.add(stream)
    void stream.push(JSON.stringify({ type: 'state', state: buildHostState(room) })).catch(() => {})
    return () => { room.hostStreams.delete(stream) }
  }

  const player = room.players.get(opts.playerId)
  if (!player || player.token !== opts.token) {
    throw createError({ statusCode: 401, message: 'Invalid player session' })
  }
  let set = room.playerStreams.get(player.id)
  if (!set) {
    set = new Set()
    room.playerStreams.set(player.id, set)
  }
  set.add(stream)
  void stream.push(JSON.stringify({ type: 'state', state: buildPlayerState(room, player.id) })).catch(() => {})
  return () => {
    const s = room.playerStreams.get(player.id)
    if (!s) return
    s.delete(stream)
    if (!s.size) room.playerStreams.delete(player.id)
  }
}

/** Host controls: start, reveal, next, shuffle_teams, kick, finish, play_again. */
export async function hostActionVocabLive(
  pin: string,
  host: { id: string, role: string },
  body: { action?: string, playerId?: string }
) {
  const room = rooms.get(pin.replace(/\s+/g, ''))
  if (!room) throw createError({ statusCode: 404, message: 'Game PIN not found' })
  if (room.hostId !== host.id && host.role !== 'admin') {
    throw createError({ statusCode: 403, message: 'Only the host teacher can control this room' })
  }

  const action = String(body.action ?? '')

  if (action === 'shuffle_teams') {
    if (room.phase !== 'LOBBY') throw createError({ statusCode: 400, message: 'Can only shuffle teams in the lobby' })
    assignTeamsInLobby(room)
    await broadcastRoom(room)
    return { ok: true }
  }

  if (action === 'kick') {
    const pid = String(body.playerId ?? '')
    const streams = room.playerStreams.get(pid)
    room.players.delete(pid)
    if (streams) {
      const kickedMsg = JSON.stringify({ type: 'state', state: { kicked: true, phase: 'FINISHED' } })
      await Promise.all([...streams].map(s => s.push(kickedMsg).catch(() => {})))
      room.playerStreams.delete(pid)
    }
    await broadcastRoom(room)
    return { ok: true }
  }

  if (action === 'start') {
    if (room.phase !== 'LOBBY') return { ok: true }
    if (!room.players.size) throw createError({ statusCode: 400, message: 'Wait for at least one student to join first' })

    room.startedAt = new Date()
    room.wordStats.clear()
    room.winnerTeamId = null
    for (const p of room.players.values()) {
      p.score = 0
      p.streak = 0
      p.bestStreak = 0
      p.correct = 0
      p.wrong = 0
      p.xpAwarded = 0
    }

    await useDb().update(vocabLiveGames).set({
      status: 'PLAYING',
      playerCount: room.players.size,
      startedAt: room.startedAt
    }).where(eq(vocabLiveGames.id, room.gameId)).catch(() => {})

    if (room.config.mode === 'RELAY') {
      // Ensure every player has a team and initialize independent relay tracks.
      if ([...room.players.values()].some(p => !p.teamId)) assignTeamsInLobby(room)
      room.relayTeams.clear()
      const byTeam = new Map<string, string[]>()
      for (const p of room.players.values()) {
        const tid = p.teamId || TEAM_PALETTE[0]!.id
        p.teamId = tid
        const list = byTeam.get(tid) ?? []
        list.push(p.id)
        byTeam.set(tid, list)
      }
      for (const [tid, memberIds] of byTeam) {
        const meta = teamMeta(tid) ?? TEAM_PALETTE[0]!
        const teamState: RelayTeamState = {
          id: tid,
          name: meta.name,
          emoji: meta.emoji,
          color: meta.color,
          memberIds,
          score: 0,
          streak: 0,
          bestStreak: 0,
          mistakes: 0,
          roundId: 0,
          question: null,
          playerOptions: {},
          lastEvent: null,
          waitingNext: false,
          nextTimer: null
        }
        dealRelayRound(room, teamState)
        room.relayTeams.set(tid, teamState)
      }
      room.phase = 'RELAY_RACING'
      await broadcastRoom(room)
      return { ok: true }
    }

    // CLASSIC or TEAM_BATTLE
    if (room.config.mode === 'TEAM_BATTLE' && [...room.players.values()].some(p => !p.teamId)) {
      assignTeamsInLobby(room)
    }
    const picked = shuffleList(room.cards).slice(0, room.config.questionCount)
    room.questions = picked.map((c, idx) => buildLiveQuestion(c, room.cards, room.config.promptType, room.config.locale, idx))
    startQuestionRound(room, 0)
    await broadcastRoom(room)
    return { ok: true }
  }

  if (action === 'reveal') {
    await revealCurrentQuestion(room)
    return { ok: true }
  }

  if (action === 'next') {
    if (room.phase === 'QUESTION') {
      await revealCurrentQuestion(room)
      return { ok: true }
    }
    if (room.phase === 'REVEAL') {
      if (room.questionIndex + 1 < room.questions.length) {
        startQuestionRound(room, room.questionIndex + 1)
        await broadcastRoom(room)
      } else {
        await finishLiveGame(room)
      }
    }
    return { ok: true }
  }

  if (action === 'finish') {
    await finishLiveGame(room)
    return { ok: true }
  }

  if (action === 'play_again') {
    clearRoomTimers(room)
    room.phase = 'LOBBY'
    room.questions = []
    room.questionIndex = 0
    room.roundAnswers.clear()
    room.relayTeams.clear()
    room.winnerTeamId = null
    room.wordStats.clear()
    for (const p of room.players.values()) {
      p.score = 0
      p.streak = 0
      p.bestStreak = 0
      p.correct = 0
      p.wrong = 0
      p.xpAwarded = 0
    }
    if (room.config.mode !== 'CLASSIC') assignTeamsInLobby(room)
    // Start a fresh DB log row for the rematch so history records both rounds.
    const [rematch] = await useDb().insert(vocabLiveGames).values({
      pin: room.pin,
      deckId: room.deckId,
      hostId: room.hostId,
      mode: room.config.mode,
      promptType: room.config.promptType,
      status: 'LOBBY',
      config: room.config
    }).returning({ id: vocabLiveGames.id }).catch(() => [null])
    if (rematch?.id) room.gameId = rematch.id
    await broadcastRoom(room)
    return { ok: true }
  }

  throw createError({ statusCode: 400, message: 'Unknown action' })
}

/** Player submits an answer in CLASSIC, TEAM_BATTLE, or Quizlet Live RELAY mode. */
export async function submitVocabLiveAnswer(
  pin: string,
  body: { playerId?: string, token?: string, optionIndex?: number, optionText?: string, roundId?: number }
) {
  const room = rooms.get(pin.replace(/\s+/g, ''))
  if (!room) throw createError({ statusCode: 404, message: 'Game PIN not found' })

  const player = room.players.get(String(body.playerId ?? ''))
  if (!player || player.token !== String(body.token ?? '')) {
    throw createError({ statusCode: 401, message: 'Invalid player session' })
  }

  // ---- Quizlet Live Team Relay ----
  if (room.config.mode === 'RELAY') {
    if (room.phase !== 'RELAY_RACING') return { ok: false }
    const team = player.teamId ? room.relayTeams.get(player.teamId) : null
    if (!team || !team.question || team.waitingNext) return { ok: false }
    if (body.roundId !== undefined && Number(body.roundId) !== team.roundId) return { ok: false }

    const picked = String(body.optionText ?? '').trim()
    const allowed = team.playerOptions[player.id] ?? []
    if (!picked || !allowed.includes(picked)) return { ok: false }

    const q = team.question
    const correct = picked.toLowerCase() === q.correctText.toLowerCase()
    recordWordStat(room, q.cardId, correct)

    if (correct) {
      player.correct++
      player.score += 100
      player.streak++
      player.bestStreak = Math.max(player.bestStreak, player.streak)
      team.score++
      team.streak++
      team.bestStreak = Math.max(team.bestStreak, team.streak)
      team.lastEvent = { type: 'correct', byName: player.name, answer: picked, correctText: q.correctText, at: Date.now() }

      if (team.score >= room.config.relayTarget) {
        room.winnerTeamId = team.id
        await finishLiveGame(room)
        return { ok: true, correct: true, finished: true }
      }
      dealRelayRound(room, team, q.cardId)
      await pushToTeamAndHost(room, team.id)
      return { ok: true, correct: true }
    }

    // Wrong tap in Relay: brief pause showing the right answer, penalize team progress, then deal fresh card.
    player.wrong++
    player.streak = 0
    team.mistakes++
    team.streak = 0
    team.score = room.config.relayResetOnWrong ? 0 : Math.max(0, team.score - 1)
    team.waitingNext = true
    team.lastEvent = { type: 'wrong', byName: player.name, answer: picked, correctText: q.correctText, at: Date.now() }
    await pushToTeamAndHost(room, team.id)

    team.nextTimer = setTimeout(() => {
      team.nextTimer = null
      if (room.phase !== 'RELAY_RACING') return
      dealRelayRound(room, team, q.cardId)
      void pushToTeamAndHost(room, team.id)
    }, 1600)

    return { ok: true, correct: false }
  }

  // ---- Kahoot CLASSIC / TEAM_BATTLE ----
  if (room.phase !== 'QUESTION') return { ok: false }
  if (room.roundAnswers.has(player.id)) return { ok: true, alreadyAnswered: true }

  const q = room.questions[room.questionIndex]
  if (!q) return { ok: false }

  const optIdx = Number(body.optionIndex)
  if (!Number.isInteger(optIdx) || optIdx < 0 || optIdx >= q.options.length) {
    throw createError({ statusCode: 400, message: 'Invalid option' })
  }

  const elapsedMs = Math.max(0, Date.now() - room.questionStartedAt)
  const correct = optIdx === q.correctIndex
  recordWordStat(room, q.cardId, correct)

  if (correct) {
    player.correct++
    player.streak++
    player.bestStreak = Math.max(player.bestStreak, player.streak)
  } else {
    player.wrong++
    player.streak = 0
  }

  const points = scoreKahootAnswer(correct, elapsedMs, room.config.timePerQuestion * 1000, player.streak)
  player.score += points
  room.roundAnswers.set(player.id, { optionIndex: optIdx, correct, points, elapsedMs })

  // Auto-reveal immediately once every connected player has answered!
  const connectedPlayers = [...room.players.keys()].filter(pid => (room.playerStreams.get(pid)?.size ?? 0) > 0)
  const expectedCount = connectedPlayers.length || room.players.size
  if (room.roundAnswers.size >= expectedCount && expectedCount > 0) {
    await revealCurrentQuestion(room)
  } else {
    // Push answered count update to host + lock confirmation to this player.
    const hostPayload = JSON.stringify({ type: 'state', state: buildHostState(room) })
    const playerPayload = JSON.stringify({ type: 'state', state: buildPlayerState(room, player.id) })
    await Promise.all([
      ...[...room.hostStreams].map(s => s.push(hostPayload).catch(() => {})),
      ...[...(room.playerStreams.get(player.id) ?? [])].map(s => s.push(playerPayload).catch(() => {}))
    ])
  }

  return { ok: true }
}

/** Recent completed live game sessions for a teacher (or a specific deck). */
export async function listVocabLiveHistory(host: { id: string, role: string }, deckId?: string) {
  const db = useDb()
  const hasDeck = !!deckId && /^[0-9a-f-]{36}$/i.test(deckId)
  const cond = hasDeck
    ? (host.role === 'admin'
        ? eq(vocabLiveGames.deckId, deckId)
        : and(eq(vocabLiveGames.deckId, deckId), eq(vocabLiveGames.hostId, host.id)))
    : eq(vocabLiveGames.hostId, host.id)
  const rows = await db.select({
    id: vocabLiveGames.id,
    pin: vocabLiveGames.pin,
    deckId: vocabLiveGames.deckId,
    deckTitle: vocabDecks.title,
    mode: vocabLiveGames.mode,
    promptType: vocabLiveGames.promptType,
    status: vocabLiveGames.status,
    playerCount: vocabLiveGames.playerCount,
    summary: vocabLiveGames.summary,
    finishedAt: vocabLiveGames.finishedAt,
    createdAt: vocabLiveGames.createdAt
  }).from(vocabLiveGames)
    .innerJoin(vocabDecks, eq(vocabDecks.id, vocabLiveGames.deckId))
    .where(cond)
    .orderBy(desc(vocabLiveGames.createdAt))
    .limit(20)

  return rows
}
