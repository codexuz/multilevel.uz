import { eq } from 'drizzle-orm'
import { speakingMocks } from '../../../../database/schema'

// The teacher's mark and note, or a corrected name: { score (0-75 or null), feedback, candidateName }.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  const body = (await readBody(event)) ?? {}
  const set: Partial<typeof speakingMocks.$inferInsert> = {}
  if ('candidateName' in body) {
    const name = cleanCandidateName(body.candidateName)
    if (!name) throw createError({ statusCode: 400, message: 'Type the candidate’s name' })
    set.candidateName = name
  }
  if ('score' in body) {
    if (body.score === null || body.score === '') {
      set.score = null
      set.gradedAt = null
    } else {
      const score = Number(body.score)
      if (!Number.isInteger(score) || score < 0 || score > 75) throw createError({ statusCode: 400, message: 'A score from 0 to 75' })
      set.score = score
      set.gradedAt = new Date()
    }
  }
  if ('feedback' in body) set.feedback = typeof body.feedback === 'string' && body.feedback.trim() ? body.feedback.trim().slice(0, 5000) : null
  if (!Object.keys(set).length) return mock
  const [row] = await useDb().update(speakingMocks).set(set).where(eq(speakingMocks.id, mock.id)).returning()
  return row
})
