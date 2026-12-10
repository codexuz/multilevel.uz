/**
 * One way of making things to learn, whatever they are: a vocabulary deck (word cards), a grammar
 * topic (its rule and games of questions) or a dictation (shared/utils/dictation.ts). They have the
 * same settings (title, description, level, cover) and are shared the same way:
 *
 * - PRIVATE: its author, and the students of the groups it is set to as homework;
 * - PUBLIC: every signed-in user too, on Discover (guests see nothing).
 *
 * Each is set to groups as homework (a DECK, GRAMMAR or DICTATION piece of an assignment), with a due
 * date, and tracked like tests, tasks and course quizzes. A teacher may set their own, or anyone's
 * public one. Admins may also feature a public grammar topic on the Grammar Island.
 */
export const CONTENT_KINDS = ['DECK', 'GRAMMAR', 'DICTATION'] as const
export type ContentKind = (typeof CONTENT_KINDS)[number]
/** Everything a teacher's library holds (the same kinds). */
export const LIBRARY_KINDS = CONTENT_KINDS
export type LibraryKind = ContentKind

export const VISIBILITIES = ['PRIVATE', 'PUBLIC'] as const
export type Visibility = (typeof VISIBILITIES)[number]

export const normalizeVisibility = (v: unknown): Visibility => (v === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE')

/** The CEFR levels both kinds are filed under. */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type CefrLevel = (typeof CEFR_LEVELS)[number]

export const TITLE_MAX = 120
export const DESCRIPTION_MAX = 600

/** What each kind is called and shown as, the same everywhere (library, Discover, homework). */
export const CONTENT_META: Record<LibraryKind, { icon: string, color: string, tile: string, tint: string }> = {
  DECK: { icon: 'i-lucide-layers', color: 'text-sky-600 dark:text-sky-400', tile: 'bg-sky-500', tint: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  GRAMMAR: { icon: 'i-lucide-puzzle', color: 'text-violet-600 dark:text-violet-400', tile: 'bg-violet-500', tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
  DICTATION: { icon: 'i-lucide-ear', color: 'text-amber-600 dark:text-amber-400', tile: 'bg-amber-500', tint: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' }
}

/** The fewest items a deck or topic needs before it can be set as homework or played (a dictation: ready, see dictationReady). */
export const MIN_DECK_CARDS = 4
export const MIN_GRAMMAR_QUESTIONS = 3

/** Where a teacher edits one. */
export const editorPath = (kind: LibraryKind, id: string) =>
  kind === 'DECK' ? `/teacher/vocabulary/${id}` : kind === 'DICTATION' ? `/teacher/dictation/${id}` : `/teacher/grammar/${id}`

/**
 * A homework piece's mark from a student's answers since it was set: each item's latest answer counts
 * (so a word missed and then learnt counts as learnt), and the piece is done once every item has been
 * answered. Items are cards of a deck, or games of a topic (their best percent).
 */
export function deckHomeworkResult(cardIds: readonly string[], answers: ReadonlyArray<{ cardId: string, correct: boolean }>) {
  if (!cardIds.length) return null
  const last = new Map<string, boolean>()
  for (const a of answers) last.set(a.cardId, a.correct)
  const seen = cardIds.filter(id => last.has(id))
  if (seen.length < cardIds.length) return { done: false, seen: seen.length, total: cardIds.length, percent: null as number | null }
  const right = cardIds.filter(id => last.get(id)).length
  return { done: true, seen: seen.length, total: cardIds.length, percent: Math.round((right / cardIds.length) * 100) }
}

/** A dictation's mark as homework: done with the first go since it was set; the best go counts. */
export function dictationHomeworkResult(percents: readonly number[]) {
  if (!percents.length) return { done: false, seen: 0, total: 1, percent: null as number | null }
  return { done: true, seen: 1, total: 1, percent: Math.max(...percents) }
}

export function grammarHomeworkResult(gameIds: readonly string[], best: Readonly<Record<string, number>>) {
  if (!gameIds.length) return null
  const played = gameIds.filter(id => best[id] != null)
  if (played.length < gameIds.length) return { done: false, seen: played.length, total: gameIds.length, percent: null as number | null }
  const mean = gameIds.reduce((s, id) => s + best[id]!, 0) / gameIds.length
  return { done: true, seen: played.length, total: gameIds.length, percent: Math.round(mean) }
}
