import type { LmsQuestionType } from './lms'
import { GRAMMAR_QUESTION_TYPES } from './grammar'
/**
 * Live classroom vocabulary games (Kahoot Classic, Kahoot Team Battle, and Quizlet Live Team Relay).
 * Shared types, team palette, question generator, scoring, and Quizlet Live option distribution.
 */

export const VOCAB_LIVE_MODES = ['CLASSIC', 'TEAM_BATTLE', 'RELAY'] as const
export type VocabLiveMode = (typeof VOCAB_LIVE_MODES)[number]

export const VOCAB_LIVE_PROMPTS = ['EN_TO_LOCAL', 'LOCAL_TO_EN', 'DEF_TO_WORD', 'AUDIO_TO_WORD', 'MIXED'] as const
export type VocabLivePrompt = (typeof VOCAB_LIVE_PROMPTS)[number]

/** How teams are made: by a size, by a number of teams, by the teacher's hand, or by the students' choice. */
export const VOCAB_LIVE_TEAM_SETUPS = ['BY_SIZE', 'BY_COUNT', 'MANUAL', 'CHOOSE'] as const
export type VocabLiveTeamSetup = (typeof VOCAB_LIVE_TEAM_SETUPS)[number]

/** Points: speed + streak (Kahoot), double points for the last questions, or right answers only. */
export const VOCAB_LIVE_SCORING = ['STANDARD', 'DOUBLE_FINAL', 'ACCURACY'] as const
export type VocabLiveScoring = (typeof VOCAB_LIVE_SCORING)[number]

/** A Relay race ends when a team reaches the target, or when the time is up. */
export const VOCAB_LIVE_RELAY_GOALS = ['TARGET', 'TIME'] as const
export type VocabLiveRelayGoal = (typeof VOCAB_LIVE_RELAY_GOALS)[number]

export interface VocabLiveConfig {
  mode: VocabLiveMode
  promptType: VocabLivePrompt
  locale: 'uz' | 'ru' | 'en'
  questionCount: number
  /** Seconds to answer each question (5–120). */
  timePerQuestion: number
  /** Pacing: after the answer is shown, go on by itself (pause, skip and next still work). */
  autoAdvance: boolean
  /** How long the answer (and the leaderboard) stay up when going on by itself. */
  revealSeconds: number
  /** A ranking between questions. */
  showLeaderboard: boolean
  /** A 3-2-1 before each question (0 = none). */
  countdownSeconds: number
  /** The whole game's time limit in minutes (0 = none): the game ends after the question in play. */
  gameMinutes: number
  teamSetup: VocabLiveTeamSetup
  teamSize: number
  teamCount: number
  relayGoal: VocabLiveRelayGoal
  relayTarget: number
  relayMinutes: number
  relayResetOnWrong: boolean
  maxPlayers: number
  allowLateJoin: boolean
  scoring: VocabLiveScoring
  /** A wrong answer keeps the streak (it only stops growing). */
  safeStreak: boolean
  /** Class mode: only this group's students join, with their own names, and results are saved to it. */
  groupId: string | null
  /** A grammar game: the exercise types it asks (none listed = every type in the topic). */
  grammarTypes: LmsQuestionType[]
}

export const DEFAULT_VOCAB_LIVE_CONFIG: VocabLiveConfig = {
  mode: 'CLASSIC',
  promptType: 'EN_TO_LOCAL',
  locale: 'uz',
  questionCount: 12,
  timePerQuestion: 20,
  autoAdvance: false,
  revealSeconds: 5,
  showLeaderboard: true,
  countdownSeconds: 3,
  gameMinutes: 0,
  teamSetup: 'BY_SIZE',
  teamSize: 3,
  teamCount: 4,
  relayGoal: 'TARGET',
  relayTarget: 10,
  relayMinutes: 3,
  relayResetOnWrong: false,
  maxPlayers: 60,
  allowLateJoin: true,
  scoring: 'STANDARD',
  safeStreak: false,
  groupId: null,
  grammarTypes: []
}

export const LIVE_LIMITS = {
  questionCount: [4, 100],
  timePerQuestion: [5, 120],
  revealSeconds: [2, 30],
  countdownSeconds: [0, 10],
  gameMinutes: [0, 120],
  teamSize: [2, 10],
  teamCount: [2, 10],
  relayTarget: [3, 50],
  relayMinutes: [1, 30],
  maxPlayers: [2, 200]
} as const

const clampInt = (v: unknown, [min, max]: readonly [number, number], fallback: number) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? v as T : fallback)

/** A game's settings made safe: known choices, numbers in range, questions no more than the deck's cards. */
export function normalizeLiveConfig(raw: Partial<VocabLiveConfig> | null | undefined, cardCount: number, base: VocabLiveConfig = DEFAULT_VOCAB_LIVE_CONFIG): VocabLiveConfig {
  const r = raw ?? {}
  const d = base
  const has = (k: keyof VocabLiveConfig) => r[k] !== undefined && r[k] !== null
  const bool = (k: keyof VocabLiveConfig) => (has(k) ? !!r[k] : d[k] as boolean)
  const num = (k: keyof typeof LIVE_LIMITS) => clampInt(has(k) ? r[k] : d[k], LIVE_LIMITS[k], d[k] as number)
  const groupId = r.groupId === null ? null : typeof r.groupId === 'string' && /^[0-9a-f-]{36}$/i.test(r.groupId) ? r.groupId : d.groupId
  return {
    mode: pick(r.mode, VOCAB_LIVE_MODES, d.mode),
    promptType: pick(r.promptType, VOCAB_LIVE_PROMPTS, d.promptType),
    locale: pick(r.locale, ['uz', 'ru', 'en'] as const, d.locale),
    questionCount: Math.min(Math.max(LIVE_LIMITS.questionCount[0], cardCount), num('questionCount')),
    timePerQuestion: num('timePerQuestion'),
    autoAdvance: bool('autoAdvance'),
    revealSeconds: num('revealSeconds'),
    showLeaderboard: bool('showLeaderboard'),
    countdownSeconds: num('countdownSeconds'),
    gameMinutes: num('gameMinutes'),
    teamSetup: pick(r.teamSetup, VOCAB_LIVE_TEAM_SETUPS, d.teamSetup),
    teamSize: num('teamSize'),
    teamCount: num('teamCount'),
    relayGoal: pick(r.relayGoal, VOCAB_LIVE_RELAY_GOALS, d.relayGoal),
    relayTarget: num('relayTarget'),
    relayMinutes: num('relayMinutes'),
    relayResetOnWrong: bool('relayResetOnWrong'),
    maxPlayers: num('maxPlayers'),
    allowLateJoin: bool('allowLateJoin'),
    scoring: pick(r.scoring, VOCAB_LIVE_SCORING, d.scoring),
    safeStreak: bool('safeStreak'),
    groupId,
    grammarTypes: Array.isArray(r.grammarTypes)
      ? GRAMMAR_QUESTION_TYPES.filter(tp => (r.grammarTypes as unknown[]).includes(tp))
      : [...d.grammarTypes]
  }
}

/** Settings a host may change while a game is running (pacing and the door); the rest only in the lobby. */
export const LIVE_CONFIG_IN_GAME: ReadonlyArray<keyof VocabLiveConfig> = ['autoAdvance', 'revealSeconds', 'showLeaderboard', 'countdownSeconds', 'timePerQuestion', 'allowLateJoin', 'maxPlayers', 'gameMinutes']

/** Whether a question (0-based) is worth double: the last quarter of the game, at least the last one. */
export function isDoubleQuestion(scoring: VocabLiveScoring, index: number, total: number): boolean {
  if (scoring !== 'DOUBLE_FINAL' || total < 1) return false
  return index >= total - Math.max(1, Math.round(total / 4))
}

/** Points for one answer under the game's scoring. */
export function scoreLiveAnswer(o: { scoring: VocabLiveScoring, correct: boolean, elapsedMs: number, timeLimitMs: number, streak: number, double: boolean }): number {
  if (!o.correct) return 0
  const base = o.scoring === 'ACCURACY' ? 1000 : scoreKahootAnswer(true, o.elapsedMs, o.timeLimitMs, o.streak)
  return o.double ? base * 2 : base
}

/** How many teams a "by size" game needs for this many players (2 at least, 10 at most). */
export function teamsForSize(players: number, teamSize: number): number {
  return Math.min(TEAM_PALETTE.length, Math.max(2, Math.ceil(players / Math.max(1, teamSize))))
}

export interface LiveTeamPreset {
  id: string
  name: string
  emoji: string
  color: string
}

export const TEAM_PALETTE: LiveTeamPreset[] = [
  { id: 'lions', name: 'Lions', emoji: '🦁', color: '#f59e0b' },
  { id: 'eagles', name: 'Eagles', emoji: '🦅', color: '#0ea5e9' },
  { id: 'foxes', name: 'Foxes', emoji: '🦊', color: '#f97316' },
  { id: 'pandas', name: 'Pandas', emoji: '🐼', color: '#10b981' },
  { id: 'wolves', name: 'Wolves', emoji: '🐺', color: '#6366f1' },
  { id: 'tigers', name: 'Tigers', emoji: '🐯', color: '#ef4444' },
  { id: 'falcons', name: 'Falcons', emoji: '🦜', color: '#ec4899' },
  { id: 'bears', name: 'Bears', emoji: '🐻', color: '#8b5cf6' },
  { id: 'sharks', name: 'Sharks', emoji: '🦈', color: '#06b6d4' },
  { id: 'owls', name: 'Owls', emoji: '🦉', color: '#84cc16' }
]

export interface LiveCardSource {
  id: string
  term: string
  partOfSpeech: string | null
  ipa: string | null
  definition: string
  translationUz: string | null
  translationRu: string | null
}

export interface LiveQuestion {
  index: number
  cardId: string
  term: string
  promptKind: Exclude<VocabLivePrompt, 'MIXED'>
  prompt: string
  subPrompt?: string | null
  /** English term spoken via /api/tts/vocab when promptKind === 'AUDIO_TO_WORD' or during reveal. */
  audioTerm: string
  options: string[]
  correctIndex: number
  correctText: string
}

export interface LiveWordStat {
  cardId: string
  term: string
  translation: string
  correct: number
  wrong: number
  accuracy: number
}

export function shuffleList<T>(list: readonly T[], rand = Math.random): T[] {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j]!, arr[i]!]
  }
  return arr
}

/** Local meaning of a card for the chosen game language, falling back cleanly to English definition. */
export function localMeaningOf(card: LiveCardSource, locale: 'uz' | 'ru' | 'en'): string {
  if (locale === 'uz' && card.translationUz?.trim()) return card.translationUz.trim()
  if (locale === 'ru' && card.translationRu?.trim()) return card.translationRu.trim()
  return card.definition.trim()
}

/** Builds a single 4-option multiple-choice question from a deck card and distractor pool. */
export function buildLiveQuestion(
  card: LiveCardSource,
  pool: LiveCardSource[],
  promptType: VocabLivePrompt,
  locale: 'uz' | 'ru' | 'en',
  index: number,
  rand = Math.random
): LiveQuestion {
  const kind: Exclude<VocabLivePrompt, 'MIXED'> = promptType === 'MIXED'
    ? (['EN_TO_LOCAL', 'LOCAL_TO_EN', 'DEF_TO_WORD', 'AUDIO_TO_WORD'] as const)[index % 4]!
    : promptType

  const localText = localMeaningOf(card, locale)
  const answerIsTerm = kind !== 'EN_TO_LOCAL'
  const correctText = answerIsTerm ? card.term.trim() : localText
  const prompt = kind === 'EN_TO_LOCAL'
    ? card.term.trim()
    : kind === 'LOCAL_TO_EN'
      ? localText
      : kind === 'DEF_TO_WORD'
        ? card.definition.trim()
        : ''
  const subPrompt = kind === 'EN_TO_LOCAL'
    ? ([card.partOfSpeech, card.ipa].filter(Boolean).join(' · ') || null)
    : kind === 'DEF_TO_WORD'
      ? (card.partOfSpeech || null)
      : null

  const seen = new Set<string>([correctText.toLowerCase()])
  const distractors: string[] = []
  for (const other of shuffleList(pool, rand)) {
    if (other.id === card.id) continue
    const candidate = (answerIsTerm ? other.term : localMeaningOf(other, locale)).trim()
    if (!candidate) continue
    const norm = candidate.toLowerCase()
    if (seen.has(norm)) continue
    seen.add(norm)
    distractors.push(candidate)
    if (distractors.length >= 3) break
  }

  const options = shuffleList([correctText, ...distractors], rand)
  const correctIndex = options.indexOf(correctText)

  return {
    index,
    cardId: card.id,
    term: card.term.trim(),
    promptKind: kind,
    prompt,
    subPrompt,
    audioTerm: card.term.trim(),
    options,
    correctIndex,
    correctText
  }
}

/**
 * Kahoot-style anti-cheat scoring:
 * - Correct answer: 500–1000 speed points (faster = higher) + streak bonus (+100 per consecutive hit, max +400).
 * - Wrong answer: 0 points.
 */
export function scoreKahootAnswer(correct: boolean, elapsedMs: number, timeLimitMs: number, newStreak: number): number {
  if (!correct) return 0
  const limit = Math.max(1000, timeLimitMs)
  const ratio = Math.max(0, Math.min(1, 1 - elapsedMs / limit))
  const speedPoints = Math.round(500 + 500 * ratio)
  const streakBonus = Math.min(4, Math.max(0, newStreak - 1)) * 100
  return speedPoints + streakBonus
}

/**
 * Splits players into balanced teams of roughly `teamSize` (minimum 2 teams when >= 2 players).
 * Returns Map<playerId, teamId>.
 */
export function assignBalancedTeams(playerIds: string[], teamSize: number, rand = Math.random): Map<string, string> {
  const result = new Map<string, string>()
  if (!playerIds.length) return result
  const shuffled = shuffleList(playerIds, rand)
  const desiredSize = Math.max(2, Math.min(6, Math.round(teamSize) || 3))
  const teamCount = shuffled.length <= 1
    ? 1
    : Math.min(TEAM_PALETTE.length, Math.max(2, Math.ceil(shuffled.length / desiredSize)))

  shuffled.forEach((pid, idx) => {
    const team = TEAM_PALETTE[idx % teamCount]!
    result.set(pid, team.id)
  })
  return result
}

/**
 * Quizlet Live Team Relay option distribution:
 * - Distributes distinct answer choices across teammates so that **exactly ONE** teammate
 *   receives `correctText` on their phone, and every teammate sees up to `optionsPerPlayer` cards
 *   (default 3–4) without duplicates on the same phone.
 */
export function distributeRelayOptions(
  correctText: string,
  distractors: string[],
  memberIds: string[],
  optionsPerPlayer = 4,
  rand = Math.random,
  holderPool?: string[]
): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!memberIds.length) return out

  const cleanDistractors = [...new Set(distractors.map(d => d.trim()).filter(d => d && d.toLowerCase() !== correctText.toLowerCase()))]
  // The right answer goes to someone who is there (connected), when anyone is.
  const pool = holderPool?.filter(id => memberIds.includes(id)) ?? []
  const holderIdx = pool.length ? memberIds.indexOf(pool[Math.floor(rand() * pool.length)]!) : Math.floor(rand() * memberIds.length)
  const shuffledDistractors = shuffleList(cleanDistractors, rand)
  let cursor = 0

  const nextDistractor = (exclude: Set<string>): string | null => {
    for (let tries = 0; tries < shuffledDistractors.length; tries++) {
      const candidate = shuffledDistractors[(cursor + tries) % shuffledDistractors.length]!
      if (!exclude.has(candidate.toLowerCase())) {
        cursor = (cursor + tries + 1) % Math.max(1, shuffledDistractors.length)
        return candidate
      }
    }
    return null
  }

  memberIds.forEach((pid, i) => {
    const isHolder = i === holderIdx
    const picked: string[] = []
    const exclude = new Set<string>([correctText.toLowerCase()])
    if (isHolder) picked.push(correctText)

    const target = Math.max(2, Math.min(optionsPerPlayer, cleanDistractors.length + (isHolder ? 1 : 0)))
    while (picked.length < target) {
      const d = nextDistractor(exclude)
      if (!d) break
      exclude.add(d.toLowerCase())
      picked.push(d)
    }
    out[pid] = shuffleList(picked, rand)
  })

  return out
}

/** Ranks the most-missed words from a completed game so the teacher can review them immediately in class. */
export function summarizeHardestWords(
  stats: Array<{ cardId: string, term: string, translation: string, correct: number, wrong: number }>,
  limit = 6
): LiveWordStat[] {
  return stats
    .filter(s => s.correct + s.wrong > 0)
    .map(s => ({
      ...s,
      accuracy: Math.round((s.correct / (s.correct + s.wrong)) * 100)
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong)
    .slice(0, limit)
}
