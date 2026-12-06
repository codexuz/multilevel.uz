import { and, count, desc, eq, gte, ilike, lt, sql } from 'drizzle-orm'
import { aiReviews, speakingMockResponses, speakingMocks } from '../../../database/schema'

// The teacher's Speaking mock exams, newest first: ?q (candidate's name), ?from & ?to (ISO times,
// the start of the first day and the end of the last), ?testId, ?status, ?page, ?limit.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const query = getQuery(event)
  const { page, limit, offset } = mockPaging(query)
  const where = [eq(speakingMocks.teacherId, user.id)]
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 80) : ''
  if (q) where.push(ilike(speakingMocks.candidateName, `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`))
  const from = typeof query.from === 'string' ? new Date(query.from) : null
  const to = typeof query.to === 'string' ? new Date(query.to) : null
  if (from && !Number.isNaN(from.getTime())) where.push(gte(speakingMocks.createdAt, from))
  if (to && !Number.isNaN(to.getTime())) where.push(lt(speakingMocks.createdAt, to))
  if (typeof query.testId === 'string' && /^[0-9a-f-]{36}$/i.test(query.testId)) where.push(eq(speakingMocks.testId, query.testId))
  if (query.status === 'DONE' || query.status === 'IN_PROGRESS') where.push(eq(speakingMocks.status, query.status))
  if (query.status === 'GRADED') where.push(sql`${speakingMocks.score} is not null`)
  if (query.status === 'UNGRADED') where.push(and(eq(speakingMocks.status, 'DONE'), sql`${speakingMocks.score} is null`)!)

  const db = useDb()
  const answers = db.select({ mockId: speakingMockResponses.mockId, n: count().as('n') }).from(speakingMockResponses).groupBy(speakingMockResponses.mockId).as('answers')
  const [rows, [total]] = await Promise.all([
    db.select({
      id: speakingMocks.id,
      candidateName: speakingMocks.candidateName,
      testId: speakingMocks.testId,
      testTitle: speakingMocks.testTitle,
      status: speakingMocks.status,
      score: speakingMocks.score,
      createdAt: speakingMocks.createdAt,
      finishedAt: speakingMocks.finishedAt,
      answers: sql<number>`coalesce(${answers.n}, 0)::int`,
      // The AI's suggestion (once written) and its state; and whether the candidate has a link.
      aiScore: sql<number | null>`case when ${aiReviews.status} = 'DONE' then ${aiReviews.score} end`,
      aiStatus: aiReviews.status,
      shared: sql<boolean>`${speakingMocks.shareToken} is not null`
    }).from(speakingMocks)
      .leftJoin(answers, eq(answers.mockId, speakingMocks.id))
      .leftJoin(aiReviews, eq(aiReviews.id, speakingMocks.aiReviewId))
      .where(and(...where))
      .orderBy(desc(speakingMocks.createdAt))
      .limit(limit).offset(offset),
    db.select({ n: count() }).from(speakingMocks).where(and(...where))
  ])
  const n = Number(total?.n ?? 0)
  return { items: rows, total: n, page, limit, pages: Math.max(1, Math.ceil(n / limit)) }
})
