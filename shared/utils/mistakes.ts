/**
 * The mistakes notebook: every Listening and Reading question a student answered wrong, and every
 * question they saved, grouped by the task they were in. A wrong answer is open until it is answered
 * right on a retry (mastered); a later wrong answer in another test opens it again.
 */

export const MISTAKE_TABS = ['OPEN', 'SAVED', 'MASTERED'] as const
export type MistakeTab = (typeof MISTAKE_TABS)[number]
export const isMistakeTab = (v: unknown): v is MistakeTab => MISTAKE_TABS.includes(v as MistakeTab)

/** One question of the notebook, as the database gives it. */
export interface MistakeItemRow {
  itemId: string
  number: number
  groupId: string
  groupType: string
  instruction: string | null
  skill: 'LISTENING' | 'READING'
  partNumber: number
  partTitle: string | null
  exam: string | null
  testTitle: string | null
  testSlug: string | null
  attemptId: string | null
  /** Wrong answers given to it, in all results. */
  wrongCount: number
  lastWrongAt: Date | string | null
  lastAnswer: string | null
  saved: boolean
  savedAt: Date | string | null
  masteredAt: Date | string | null
  retries: number
  lastRetryAt: Date | string | null
}

export type ItemStatus = 'OPEN' | 'MASTERED' | 'SAVED'

const time = (v: Date | string | null | undefined) => (v == null ? null : new Date(v).getTime())

/** Open: a wrong answer not yet put right since. Mastered: put right on a retry. Saved: never wrong. */
export function itemStatus(row: Pick<MistakeItemRow, 'lastWrongAt' | 'masteredAt'>): ItemStatus {
  const wrong = time(row.lastWrongAt)
  if (wrong == null) return 'SAVED'
  const mastered = time(row.masteredAt)
  return mastered != null && mastered >= wrong ? 'MASTERED' : 'OPEN'
}

export interface MistakeGroup {
  groupId: string
  type: string
  instruction: string | null
  skill: 'LISTENING' | 'READING'
  partNumber: number
  partTitle: string | null
  exam: string | null
  test: { title: string, slug: string | null } | null
  attemptId: string | null
  /** The open questions of the group (numbers), and every question of it in the notebook. */
  open: number[]
  mastered: number[]
  numbers: number[]
  saved: boolean
  /** Your last wrong answers, by question number. */
  answers: Record<number, string>
  wrongCount: number
  retries: number
  /** When it last went wrong (or was saved): the newest first. */
  at: string | null
  status: 'OPEN' | 'MASTERED' | 'SAVED'
}

const iso = (v: Date | string | null | undefined) => (v == null ? null : new Date(v).toISOString())

/** Questions into their tasks, newest first; open tasks before the rest. */
export function groupMistakes(rows: MistakeItemRow[]): MistakeGroup[] {
  const byGroup = new Map<string, MistakeGroup>()
  for (const row of rows) {
    let g = byGroup.get(row.groupId)
    if (!g) {
      g = {
        groupId: row.groupId, type: row.groupType, instruction: row.instruction, skill: row.skill,
        partNumber: row.partNumber, partTitle: row.partTitle, exam: row.exam,
        test: row.testTitle ? { title: row.testTitle, slug: row.testSlug } : null,
        attemptId: row.attemptId, open: [], mastered: [], numbers: [], saved: false, answers: {},
        wrongCount: 0, retries: 0, at: null, status: 'SAVED'
      }
      byGroup.set(row.groupId, g)
    }
    const status = itemStatus(row)
    g.numbers.push(row.number)
    if (status === 'OPEN') g.open.push(row.number)
    if (status === 'MASTERED') g.mastered.push(row.number)
    if (row.saved) g.saved = true
    if (row.lastAnswer != null && status !== 'SAVED') g.answers[row.number] = row.lastAnswer
    g.wrongCount += row.wrongCount
    g.retries = Math.max(g.retries, row.retries)
    const at = iso(row.lastWrongAt) ?? iso(row.savedAt)
    if (at && (!g.at || at > g.at)) {
      g.at = at
      if (row.testTitle) g.test = { title: row.testTitle, slug: row.testSlug }
      if (row.attemptId) g.attemptId = row.attemptId
    }
  }
  const groups = [...byGroup.values()]
  for (const g of groups) {
    g.numbers.sort((a, b) => a - b)
    g.open.sort((a, b) => a - b)
    g.mastered.sort((a, b) => a - b)
    g.status = g.open.length ? 'OPEN' : g.mastered.length ? 'MASTERED' : 'SAVED'
  }
  const rank = { OPEN: 0, SAVED: 1, MASTERED: 2 }
  return groups.sort((a, b) => rank[a.status] - rank[b.status] || (b.at ?? '').localeCompare(a.at ?? ''))
}

/** Which tab a task is listed in. A saved task is in Saved, and also in To review while it is open. */
export function inTab(group: Pick<MistakeGroup, 'status' | 'saved'>, tab: MistakeTab) {
  if (tab === 'SAVED') return group.saved
  return group.status === tab
}

export function mistakeCounts(groups: Pick<MistakeGroup, 'status' | 'saved'>[]) {
  return Object.fromEntries(MISTAKE_TABS.map(tab => [tab, groups.filter(g => inTab(g, tab)).length])) as Record<MistakeTab, number>
}

/** The next task to retry after this one: the next open one in the list, else the first open one. */
export function nextOpen(groups: Pick<MistakeGroup, 'groupId' | 'status'>[], current: string | null): string | null {
  const open = groups.filter(g => g.status === 'OPEN' && g.groupId !== current)
  if (!open.length) return null
  const at = groups.findIndex(g => g.groupId === current)
  return (at < 0 ? open[0] : groups.slice(at + 1).find(g => g.status === 'OPEN' && g.groupId !== current) ?? open[0])!.groupId
}
