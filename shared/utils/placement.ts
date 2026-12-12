/**
 * The placement check in onboarding: ten short questions, two at each level from A1 to C1, in
 * order of difficulty. Each has one right answer among four, and "I don't know" (null) so nobody
 * has to guess. The level is the score's band, held below the first level where both are wrong.
 */
export const PLACEMENT_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const
export type PlacementLevel = (typeof PLACEMENT_LEVELS)[number]

export interface PlacementQuestion {
  level: PlacementLevel
  /** The sentence, with ___ where the answer goes. */
  prompt: string
  options: [string, string, string, string]
  /** Index of the right option. */
  answer: number
}

export const PLACEMENT: PlacementQuestion[] = [
  { level: 'A1', prompt: 'She ___ a teacher at our school.', options: ['am', 'is', 'are', 'be'], answer: 1 },
  { level: 'A1', prompt: 'Where ___ you from?', options: ['is', 'do', 'are', 'does'], answer: 2 },
  { level: 'A2', prompt: 'I ___ to Samarkand with my family last summer.', options: ['go', 'went', 'have gone', 'was going'], answer: 1 },
  { level: 'A2', prompt: 'There isn\'t ___ milk left in the fridge.', options: ['some', 'many', 'any', 'a'], answer: 2 },
  { level: 'B1', prompt: 'If it rains tomorrow, we ___ at home.', options: ['stay', 'would stay', 'stayed', 'will stay'], answer: 3 },
  { level: 'B1', prompt: 'I have been learning English ___ three years.', options: ['since', 'for', 'during', 'from'], answer: 1 },
  { level: 'B2', prompt: 'By the time we got to the cinema, the film ___.', options: ['had already started', 'has already started', 'already started', 'was already starting'], answer: 0 },
  { level: 'B2', prompt: 'The new law had a significant ___ on small businesses.', options: ['affect', 'attention', 'impact', 'account'], answer: 2 },
  { level: 'C1', prompt: 'Not only ___ the deadline, but he also went over the budget.', options: ['he missed', 'did he miss', 'he did miss', 'missed he'], answer: 1 },
  { level: 'C1', prompt: 'Her argument was so ___ that nobody could find a flaw in it.', options: ['outspoken', 'far-fetched', 'watertight', 'overflowing'], answer: 2 }
]

/** The level ten answers point to (an answer is the option's index, or null for "I don't know"). */
export function placementLevel(answers: (number | null)[]): PlacementLevel {
  const right = PLACEMENT.map((q, i) => answers[i] === q.answer)
  const score = right.filter(Boolean).length
  const byScore = Math.min(PLACEMENT_LEVELS.length - 1, Math.max(0, Math.floor((score - 1) / 2)))
  // Not above a level where both questions went wrong (the one under it at most).
  const wall = PLACEMENT_LEVELS.findIndex(l => PLACEMENT.every((q, i) => q.level !== l || !right[i]))
  return PLACEMENT_LEVELS[wall < 0 ? byScore : Math.min(byScore, Math.max(0, wall - 1))]!
}
