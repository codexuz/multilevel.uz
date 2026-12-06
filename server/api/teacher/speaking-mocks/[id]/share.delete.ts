import { eq } from 'drizzle-orm'
import { speakingMocks } from '../../../../database/schema'

// Stops sharing: the candidate's link no longer opens (sharing again makes a new one).
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  await useDb().update(speakingMocks).set({ shareToken: null }).where(eq(speakingMocks.id, mock.id))
  return { ok: true }
})
