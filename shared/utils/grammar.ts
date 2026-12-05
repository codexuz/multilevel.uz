import type { LmsQuestionType } from './lms'

/**
 * Grammar topics (shared/utils/authoring.ts): each with its rule and games, written by teachers, private
 * or public, set to groups as homework; the Grammar Island shows those an admin features, by level (an
 * island each). A game is a set of course-quiz questions of one kind (shared/utils/lms.ts), marked the
 * same way.
 */
export const GRAMMAR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type GrammarLevel = (typeof GRAMMAR_LEVELS)[number]

export const GRAMMAR_STATUSES = ['DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED'] as const
export type GrammarStatus = (typeof GRAMMAR_STATUSES)[number]

/** The question types a grammar game may use (no recordings, dictation or essays). */
export const GRAMMAR_QUESTION_TYPES: LmsQuestionType[] = [
  'SINGLE_CHOICE', 'MCQ', 'SENTENCE_BUILD', 'ERROR_SPOT', 'SHORT_ANSWER', 'NOTE_COMPLETION', 'SUMMARY_COMPLETION',
  'SUMMARY_DRAG_DROP', 'TRUE_FALSE', 'ORDER', 'TRANSLATION', 'MATCHING', 'CATEGORIZE'
]

/** The kinds of game a topic usually has (a starting title and question type for each). */
export const GRAMMAR_GAME_KINDS = [
  { id: 'CHOOSE', type: 'SINGLE_CHOICE', icon: 'i-lucide-circle-dot', title: 'Choose the right form' },
  { id: 'BUILD', type: 'SENTENCE_BUILD', icon: 'i-lucide-blocks', title: 'Build the sentence' },
  { id: 'ERRORS', type: 'ERROR_SPOT', icon: 'i-lucide-search-x', title: 'Error hunt' },
  { id: 'GAPS', type: 'SHORT_ANSWER', icon: 'i-lucide-text-cursor-input', title: 'Fill the gap' },
  { id: 'SORT', type: 'CATEGORIZE', icon: 'i-lucide-layout-grid', title: 'Sort it out' },
  { id: 'MATCH', type: 'MATCHING', icon: 'i-lucide-link', title: 'Match the halves' }
] as const satisfies ReadonlyArray<{ id: string, type: LmsQuestionType, icon: string, title: string }>

/** Visual island theme metadata per CEFR level. */
export const GRAMMAR_ISLAND_META: Record<GrammarLevel, { emoji: string, color: string, gradient: string }> = {
  A1: { emoji: '🏝️', color: '#10b981', gradient: 'from-emerald-500/15 to-teal-500/5' },
  A2: { emoji: '🌴', color: '#0ea5e9', gradient: 'from-sky-500/15 to-cyan-500/5' },
  B1: { emoji: '⛰️', color: '#6366f1', gradient: 'from-indigo-500/15 to-violet-500/5' },
  B2: { emoji: '🌋', color: '#f59e0b', gradient: 'from-amber-500/15 to-orange-500/5' },
  C1: { emoji: '🏔️', color: '#ec4899', gradient: 'from-pink-500/15 to-rose-500/5' },
  C2: { emoji: '🗻', color: '#64748b', gradient: 'from-slate-500/15 to-zinc-500/5' }
}

/** An icon for a game from the type of its questions. */
export function grammarGameIcon(type?: string | null): string {
  return GRAMMAR_GAME_KINDS.find(k => k.type === type)?.icon
    ?? (type === 'MCQ' || type === 'TRUE_FALSE' ? 'i-lucide-list-checks' : type === 'ORDER' ? 'i-lucide-arrow-up-down' : type === 'TRANSLATION' ? 'i-lucide-languages' : 'i-lucide-puzzle')
}

/**
 * A topic's stars from the best percent in each game: one for an average of 50% or more, two for
 * 75%, three for 90% with every game played.
 */
export function grammarStars(best: Record<string, number>, gameIds: string[]): number {
  if (!gameIds.length) return 0
  const scores = gameIds.map(id => best[id] ?? 0)
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length
  const allPlayed = gameIds.every(id => best[id] != null)
  if (avg >= 90 && allPlayed) return 3
  if (avg >= 75) return 2
  if (avg >= 50) return 1
  return 0
}

/** How many questions the mixed practice round draws (the server asks for at least this many, or all). */
export const GRAMMAR_PRACTICE_SIZE = 10

/** Fisher–Yates with an injectable random source (tests pass a fixed one). */
export function grammarShuffle<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j]!, arr[i]!]
  }
  return arr
}

const CHOICE_KEYS = 'ABCDEFGHIJKL'

/**
 * Choice options shuffled and lettered again A, B, C… in their new order, so a replay is not the
 * same as the last play. `toOriginal` turns a shown letter back into the stored one (for marking),
 * `toShown` a stored letter into the one on screen (for showing the right answer).
 */
export function relabelChoices<O extends { key: string }>(options: readonly O[], rand: () => number = Math.random) {
  const mixed = grammarShuffle(options, rand)
  const toOriginal: Record<string, string> = {}
  const toShown: Record<string, string> = {}
  const shown = mixed.map((o, i) => {
    const key = CHOICE_KEYS[i] ?? o.key
    toOriginal[key] = o.key.toUpperCase()
    toShown[o.key.toUpperCase()] = key
    return { ...o, key }
  })
  return { options: shown, toOriginal, toShown }
}

const wordKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')

/**
 * Where the wrong word is in an error-hunt sentence: its token index, or -1 when it is missing or
 * appears more than once (then we cannot tell which one the learner should pick).
 */
export function errorWordIndex(tokens: readonly string[], wrongWord: string): number {
  const target = wordKey(wrongWord)
  if (!target) return -1
  const hits = tokens.map((t, i) => (wordKey(t) === target ? i : -1)).filter(i => i >= 0)
  return hits.length === 1 ? hits[0]! : -1
}

/** The words of a sentence as tiles: split on spaces, the full stop / ? / ! at the end left off. */
export function sentenceTiles(sentence: string): string[] {
  return sentence.trim().replace(/[.!?]+$/, '').split(/\s+/).filter(Boolean)
}

/** Whether two sentences use exactly the same words (any order, punctuation and case ignored). */
export function sameWords(a: string, b: string): boolean {
  const bag = (s: string) => s.split(/\s+/).map(wordKey).filter(Boolean).sort().join(' ')
  return bag(a) !== '' && bag(a) === bag(b)
}

/** A URL-safe slug from a title and level ("present-perfect-b1"). */
export function grammarSlug(title: string, level: string): string {
  const base = title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${base || 'topic'}-${level.toLowerCase()}`
}
