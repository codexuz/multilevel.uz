import type { LmsQuestionType } from './lms'

/**
 * Grammar Island: grammar topics by level (an island each, A1…C1), each with its rule and games,
 * written by teachers and published by admins. A game is a set of course-quiz questions of one
 * kind (shared/utils/lms.ts), marked the same way.
 */
export const GRAMMAR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const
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
  C1: { emoji: '🏔️', color: '#ec4899', gradient: 'from-pink-500/15 to-rose-500/5' }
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

/** A URL-safe slug from a title and level ("present-perfect-b1"). */
export function grammarSlug(title: string, level: string): string {
  const base = title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036F]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${base || 'topic'}-${level.toLowerCase()}`
}
