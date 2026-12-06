import { eq } from 'drizzle-orm'
import { speakingMocks } from '../../../../database/schema'

// The last turn is recorded: the mock exam is done and waits for the teacher's mark.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  if (mock.status !== 'DONE') await useDb().update(speakingMocks).set({ status: 'DONE', finishedAt: new Date() }).where(eq(speakingMocks.id, mock.id))
  return { ok: true }
})
