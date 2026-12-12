/**
 * The free score calculators (pages/calculator): Multilevel right answers to scaled scores and an
 * overall score, beside the IELTS band tables in exams.ts. The scaled-score tables live here so the
 * marking (server/utils/score.ts) and the calculator read the same numbers.
 */
import { rawToBand } from './exams'

// Index = right answers (0..35); the value is the official average scaled score (0–75). A variant's
// difficulty may shift them slightly.
export const MULTILEVEL_LISTENING_SCALE: readonly number[] = [
  0,
  23, 26, 28, 30, 33, 34, 36, 38, 39, 41,
  42, 44, 45, 47, 48, 50, 51, 53, 54, 55,
  57, 58, 60, 61, 63, 65, 66, 68, 70, 72,
  73, 74, 75, 75, 75
]
export const MULTILEVEL_READING_SCALE: readonly number[] = [
  0,
  20, 24, 27, 29, 32, 34, 36, 38, 39, 41,
  42, 44, 45, 46, 48, 49, 51, 52, 54, 55,
  57, 58, 60, 61, 63, 65, 66, 68, 70, 71,
  73, 74, 75, 75, 75
]
/** Questions in a Multilevel Listening or Reading section. */
export const MULTILEVEL_QUESTIONS = 35

/** The Multilevel scaled score (0–75) for right answers in Listening or Reading. */
export function multilevelScaled(skill: 'LISTENING' | 'READING', correct: number) {
  const table = skill === 'LISTENING' ? MULTILEVEL_LISTENING_SCALE : MULTILEVEL_READING_SCALE
  const i = Math.max(0, Math.min(Math.round(Number(correct) || 0), table.length - 1))
  return table[i]!
}

/** The Multilevel overall: the mean of the four skill scores (0–75), rounded; null until all four exist. */
export function multilevelOverall(scores: Array<number | null | undefined>) {
  if (scores.length !== 4 || scores.some(s => s == null || !Number.isFinite(s))) return null
  const clamp = (s: number) => Math.max(0, Math.min(75, s))
  return Math.round((scores as number[]).reduce((sum, s) => sum + clamp(s), 0) / 4)
}

/** The CEFR level of a Multilevel score: 65+ C1, 51+ B2, 38+ B1, below that A2 (below B1). */
export function multilevelCefr(score: number | null | undefined) {
  if (score == null) return null
  if (score >= 65) return 'C1'
  if (score >= 51) return 'B2'
  if (score >= 38) return 'B1'
  return 'A2'
}

/** The fewest right answers that reach a score, or null when no number of right answers does. */
export function answersFor(skill: 'LISTENING' | 'READING', target: number) {
  const table = skill === 'LISTENING' ? MULTILEVEL_LISTENING_SCALE : MULTILEVEL_READING_SCALE
  const i = table.findIndex(s => s >= target)
  return i < 0 ? null : i
}

/** The fewest right answers out of 40 that reach an IELTS band, or null. */
export function ieltsAnswersFor(skill: 'LISTENING' | 'READING', module: string | null | undefined, band: number) {
  for (let r = 0; r <= 40; r++) if (rawToBand(skill, module, r) >= band) return r
  return null
}
