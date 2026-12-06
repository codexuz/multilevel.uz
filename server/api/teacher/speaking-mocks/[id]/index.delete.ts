import { eq } from 'drizzle-orm'
import { speakingMocks } from '../../../../database/schema'

// Deletes a mock exam and its answers.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  await useDb().delete(speakingMocks).where(eq(speakingMocks.id, mock.id))
  return { ok: true }
})
