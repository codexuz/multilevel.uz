/**
 * The daily study plan: what to do today, worked out from the week's plan (server/utils/study-plan.ts).
 * One practice item a day: a whole section on the days the week needs one to keep pace (the most
 * behind skill first), otherwise one part of the day's skill, the skills taken in turn, furthest
 * behind the target first. Then words due, five minutes with Mee and mistakes to retry. Each item
 * says roughly how long it takes; the page adds them up.
 */
export const PLAN_SKILLS = ['LISTENING', 'READING', 'WRITING', 'SPEAKING'] as const
export type PlanSkill = (typeof PLAN_SKILLS)[number]

/** Minutes for one part, and for a whole section. */
export const PART_MINUTES: Record<PlanSkill, number> = { LISTENING: 10, READING: 20, WRITING: 25, SPEAKING: 10 }
export const SECTION_MINUTES: Record<PlanSkill, number> = { LISTENING: 35, READING: 60, WRITING: 60, SPEAKING: 15 }

export type PlanItem
  = | { key: 'section', skill: PlanSkill, score: number | null, target: number, minutes: number, done: boolean, to: string }
    | { key: 'practice', skill: PlanSkill, score: number | null, target: number, minutes: number, done: boolean, to: string }
    | { key: 'words', n: number, minutes: number, done: boolean, to: string }
    | { key: 'talk', left: number, used: number, topic: string, minutes: number, done: boolean, to: string }
    | { key: 'mistakes', n: number, minutes: number, done: boolean, to: string }

export interface DayInput {
  exam: 'IELTS' | 'MULTILEVEL'
  /** YYYY-MM-DD, Tashkent. */
  today: string
  target: number
  /** Each skill's score now (null: none yet). */
  scores: Record<PlanSkill, number | null>
  /** Skills the library has a whole section of; the plan only sends people to what exists. */
  offered: PlanSkill[]
  /** The week's whole sections still to sit, furthest behind first. */
  sectionsLeft: PlanSkill[]
  /** A part to practise for a skill, when insights found a weak spot in it. */
  practise: Partial<Record<PlanSkill, string>>
  /** What was handed in today: skills, and whether any was a whole section. */
  doneToday: { skills: PlanSkill[], section: PlanSkill | null }
  /** The level placement or the learner gave (A1 … C1), for where a beginner starts. */
  level: string | null
  wordsDue: number
  /** Mistakes waiting for a retry. */
  mistakes: number
  /** Today's speaking: null when the call is not offered. */
  talk: { left: number, used: number, topic: string } | null
}

const dayNumber = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 864e5)
/** Days left in the week, today included (Monday 7 … Sunday 1). */
export const daysLeftInWeek = (today: string) => 7 - (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7

/** The day's skill: the offered skills in turn, furthest behind the target first. */
export function skillOfDay(input: Pick<DayInput, 'today' | 'target' | 'scores' | 'offered'>): PlanSkill {
  const list = (input.offered.length ? input.offered : [...PLAN_SKILLS])
    .slice()
    .sort((a, b) => (input.target - (input.scores[b] ?? -1)) - (input.target - (input.scores[a] ?? -1)))
  return list[((dayNumber(input.today) % list.length) + list.length) % list.length]!
}

/** Whether today should be a whole section: when the week's left need one every other day or more. */
export const sectionDay = (left: number, today: string) => left > 0 && left * 2 >= daysLeftInWeek(today)

export function dailyPlan(input: DayInput): PlanItem[] {
  const items: PlanItem[] = []
  const tests = (skill: PlanSkill, part?: number) => `/tests?exam=${input.exam}&skill=${skill}${part ? `&part=${part}` : ''}`
  const s = input.doneToday.section
  if (s) {
    items.push({ key: 'section', skill: s, score: input.scores[s], target: input.target, minutes: SECTION_MINUTES[s], done: true, to: tests(s) })
  } else if (sectionDay(input.sectionsLeft.length, input.today)) {
    // The most behind first; between skills as far behind (none sat yet, say), the shortest.
    const first = input.scores[input.sectionsLeft[0]!]
    const k = input.sectionsLeft.filter(x => input.scores[x] === first).sort((a, b) => SECTION_MINUTES[a] - SECTION_MINUTES[b])[0]!
    items.push({ key: 'section', skill: k, score: input.scores[k], target: input.target, minutes: SECTION_MINUTES[k], done: false, to: tests(k) })
  } else {
    const k = skillOfDay(input)
    // A beginner starts on the first part, the easiest; others on their weak spot, if there is one.
    const beginner = input.level === 'A1' || input.level === 'A2'
    const to = (!beginner && input.practise[k]) || tests(k, beginner ? 1 : undefined)
    items.push({ key: 'practice', skill: k, score: input.scores[k], target: input.target, minutes: PART_MINUTES[k], done: input.doneToday.skills.includes(k), to })
  }
  if (input.wordsDue > 0) items.push({ key: 'words', n: input.wordsDue, minutes: Math.min(10, Math.max(3, Math.ceil(input.wordsDue / 4))), done: false, to: '/words/review' })
  if (input.talk) items.push({ key: 'talk', ...input.talk, minutes: 5, done: input.talk.used >= 60, to: '/tutor/talk' })
  if (input.mistakes > 0) items.push({ key: 'mistakes', n: input.mistakes, minutes: Math.min(10, input.mistakes * 2), done: false, to: '/mistakes' })
  return items
}
