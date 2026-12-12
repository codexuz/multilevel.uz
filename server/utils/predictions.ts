import { and, eq, inArray } from 'drizzle-orm'
import { testUnlocks, tests } from '../database/schema'
import { testSummary } from './content'

/**
 * Prediction tests: the platform's guesses at the next real exam, a premium collection
 * (pages/predictions.vue). Each is a test of category PREDICTION with the month it predicts;
 * the newest month first. Anyone may look; sitting one needs Premium, or the test opened with credits.
 */

/** This month in Tashkent, YYYY-MM. */
export const tashkentMonth = (now = Date.now()) => new Date(now + 5 * 3600e3).toISOString().slice(0, 7)

export async function predictionsFor(user: { id: string, role: string } | null, exam: 'IELTS' | 'MULTILEVEL' | null) {
  const db = useDb()
  const rows = await db.query.tests.findMany({
    where: and(eq(tests.status, 'PUBLISHED'), eq(tests.visibility, 'PUBLIC'), eq(tests.category, 'PREDICTION'),
      exam === 'MULTILEVEL' ? eq(tests.module, 'MULTILEVEL') : exam === 'IELTS' ? inArray(tests.module, ['ACADEMIC', 'GENERAL_TRAINING']) : undefined),
    with: { sections: { orderBy: (s: any, { asc }: any) => [asc(s.position)], with: { items: { with: { part: { with: { groups: { with: { items: { columns: { id: true } } } } } } } } } } } as any
  }) as any[]
  const { premium } = await accessOf(user)
  const opened = user && !premium && rows.length
    ? new Set((await db.select({ id: testUnlocks.testId }).from(testUnlocks).where(and(eq(testUnlocks.userId, user.id), inArray(testUnlocks.testId, rows.map(r => r.id))))).map(r => r.id))
    : new Set<string>()
  const now = tashkentMonth()
  const byMonth = new Map<string, any[]>()
  for (const row of rows) {
    const month = row.predictionMonth ?? tashkentMonth(new Date(row.publishedAt ?? row.createdAt).getTime())
    const { teacherId: _t, createdById: _c, ...rest } = testSummary(row)
    if (!byMonth.has(month)) byMonth.set(month, [])
    byMonth.get(month)!.push({ ...rest, predictionMonth: month, locked: !premium && !opened.has(row.id) })
  }
  const months = [...byMonth.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, list]) => ({
      month,
      upcoming: month >= now,
      tests: list.sort((a, b) => (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) || String(a.title).localeCompare(String(b.title), undefined, { numeric: true }))
    }))
  return { premium, month: now, months }
}
