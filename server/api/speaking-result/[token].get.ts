import { asc, eq } from 'drizzle-orm'
import { speakingMockResponses, speakingMocks, users } from '../../database/schema'

// A Speaking mock exam's result, for the candidate: opened from the link their teacher shared, with no
// sign-in (the token is the key). The teacher's mark and feedback, the recordings with their
// questions, and (when the teacher chose to include it) the AI examiner's detailed feedback.
export default defineEventHandler(async (event) => {
  const token = String(getRouterParam(event, 'token') ?? '')
  if (!/^[\w-]{16,64}$/.test(token)) throw createError({ statusCode: 404, message: 'Not found' })
  const db = useDb()
  const [row] = await db.select({ mock: speakingMocks, teacher: users.name }).from(speakingMocks)
    .leftJoin(users, eq(users.id, speakingMocks.teacherId)).where(eq(speakingMocks.shareToken, token)).limit(1)
  if (!row || row.mock.status !== 'DONE') throw createError({ statusCode: 404, message: 'Not found' })
  const m = row.mock
  setResponseHeader(event, 'X-Robots-Tag', 'noindex')

  const responses = await db.select({ partId: speakingMockResponses.partId, position: speakingMockResponses.position, audioRef: speakingMockResponses.audioRef })
    .from(speakingMockResponses).where(eq(speakingMockResponses.mockId, m.id)).orderBy(asc(speakingMockResponses.createdAt))
  let speaking: ReturnType<typeof paperSection>['speaking'] = []
  if (m.testId) {
    const test = await loadTest({ id: m.testId }).catch(() => null)
    const section = test?.sections.find((s: any) => s.skill === 'SPEAKING')
    if (section) speaking = paperSection(section).speaking
  }
  let ai = null
  if (m.shareAi && m.aiReviewId) {
    const v = await aiReviewView(m.aiReviewId)
    if (v?.status === 'DONE') {
      const { id: _id, userId: _u, attemptId: _a, texts: _t, error: _e, ...rest } = v
      ai = rest
    }
  }
  return {
    candidateName: m.candidateName,
    testTitle: m.testTitle,
    teacher: row.teacher ?? null,
    date: m.finishedAt ?? m.createdAt,
    score: m.score,
    feedback: m.feedback,
    speaking,
    responses: responses.map(r => ({ partId: r.partId, position: r.position, audioUrl: sign(r.audioRef) ?? r.audioRef })),
    ai
  }
})
