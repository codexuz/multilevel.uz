/**
 * Live classroom vocabulary games (Kahoot Classic, Kahoot Team Battle, and Quizlet Live Team Relay).
 * Shared types, team palette, question generator, scoring, and Quizlet Live option distribution.
 */

export const VOCAB_LIVE_MODES = ['CLASSIC', 'TEAM_BATTLE', 'RELAY'] as const
export type VocabLiveMode = (typeof VOCAB_LIVE_MODES)[number]

export const VOCAB_LIVE_PROMPTS = ['EN_TO_LOCAL', 'LOCAL_TO_EN', 'DEF_TO_WORD', 'AUDIO_TO_WORD', 'MIXED'] as const
export type VocabLivePrompt = (typeof VOCAB_LIVE_PROMPTS)[number]

export interface VocabLiveConfig {
  mode: VocabLiveMode
  promptType: VocabLivePrompt
  questionCount: number
  timePerQuestion: number
  teamSize: number
  relayTarget: number
  relayResetOnWrong: boolean
  locale: 'uz' | 'ru' | 'en'
}

export const DEFAULT_VOCAB_LIVE_CONFIG: VocabLiveConfig = {
  mode: 'CLASSIC',
  promptType: 'EN_TO_LOCAL',
  questionCount: 12,
  timePerQuestion: 15,
  teamSize: 3,
  relayTarget: 10,
  relayResetOnWrong: false,
  locale: 'uz'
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
  rand = Math.random
): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!memberIds.length) return out

  const cleanDistractors = [...new Set(distractors.map(d => d.trim()).filter(d => d && d.toLowerCase() !== correctText.toLowerCase()))]
  const holderIdx = Math.floor(rand() * memberIds.length)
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
