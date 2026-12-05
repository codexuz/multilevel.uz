import type { LmsQuestionConfig, LmsQuestionDto, LmsQuestionGrade, LmsQuestionType } from './lms'

/**
 * Live games played from a grammar topic (server/utils/vocab-live.ts): every question of every game
 * of the topic, in order, each answered on the phones the way it is in practice (components/lms/
 * QuestionPlayer.vue) and marked by the same marker. Single choice and true/false questions are the
 * coloured tiles of a vocabulary game; the rest are answered and then sent.
 */

/** Where a live game's questions come from. */
export type LiveSource = 'DECK' | 'GRAMMAR'

/** One tile of a tile question: the value sent as the answer, and what it shows. */
export interface GrammarLiveChoice {
  value: string
  text: string
  imageRef?: string | null
}

/** Question types answered by tapping a tile (the tap is the answer). */
export const GRAMMAR_LIVE_TILE_TYPES: readonly LmsQuestionType[] = ['SINGLE_CHOICE', 'TRUE_FALSE']

/** The tiles of a tile question (true/false: TRUE, FALSE and maybe NOT_GIVEN, labelled by the screen). */
export function grammarLiveChoices(q: { type: string, config: unknown }): GrammarLiveChoice[] | null {
  const cfg = (q.config ?? {}) as LmsQuestionConfig
  if (q.type === 'SINGLE_CHOICE') {
    const options = cfg.options ?? []
    return options.length >= 2 ? options.map(o => ({ value: o.key.toUpperCase(), text: o.text ?? '', imageRef: o.imageRef ?? null })) : null
  }
  if (q.type === 'TRUE_FALSE') {
    return [
      { value: 'TRUE', text: 'TRUE' },
      { value: 'FALSE', text: 'FALSE' },
      ...(cfg.allowNotGiven ? [{ value: 'NOT_GIVEN', text: 'NOT_GIVEN' }] : [])
    ]
  }
  return null
}

/**
 * Seconds to answer a question: the game's time for a tap, more for typing and building, most for
 * matching, sorting and filling several gaps.
 */
export function grammarLiveSeconds(type: string, base: number): number {
  const factor = GRAMMAR_LIVE_TILE_TYPES.includes(type as LmsQuestionType) || type === 'MCQ'
    ? 1
    : ['MATCHING', 'CATEGORIZE', 'ORDER', 'NOTE_COMPLETION', 'SUMMARY_COMPLETION', 'SUMMARY_DRAG_DROP'].includes(type) ? 2 : 1.5
  return Math.min(180, Math.round(base * factor))
}

/** A grammar question as the host and the phones see it. */
export interface GrammarLiveView {
  index: number
  type: LmsQuestionType
  gameTitle: string
  /** The question without its answer key (as practice shows it). */
  question: LmsQuestionDto
  choices: GrammarLiveChoice[] | null
  /** After the answer is shown, for a tap question: the right tiles' values. */
  correctValues: string[] | null
  /** After the answer is shown: the right answer in words, one line each. */
  answerLines: string[] | null
  /** After the answer is shown, on the host: how the room did. */
  tally: { correct: number, partial: number, wrong: number, none: number } | null
}

/** A phone's own answer to the grammar question in play. */
export interface GrammarLiveMine {
  answer: unknown
  /** After the answer is shown. */
  grade: LmsQuestionGrade | null
  points: number | null
}

/** Whether an answer is complete enough to send (empty boxes, nothing picked, nothing placed: not yet). */
export function grammarAnswerReady(answer: unknown): boolean {
  if (answer == null || answer === '') return false
  if (Array.isArray(answer)) return answer.length > 0
  if (typeof answer === 'object') {
    const obj = answer as Record<string, unknown>
    if ('index' in obj) return typeof obj.index === 'number'
    return Object.values(obj).some(v => v != null && String(v).trim() !== '')
  }
  return String(answer).trim() !== ''
}
