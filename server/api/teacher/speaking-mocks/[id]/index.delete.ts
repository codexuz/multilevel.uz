import { eq } from 'drizzle-orm'
import { aiReviews, speakingMocks } from '../../../../database/schema'

// Deletes a mock exam and its answers. The AI's marking of it is emptied (what was heard and written
// goes) but the row stays, so it still counts toward the day's AI markings.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  await useDb().delete(speakingMocks).where(eq(speakingMocks.id, mock.id))
  if (mock.aiReviewId) await useDb().update(aiReviews).set({ input: [], result: null }).where(eq(aiReviews.id, mock.aiReviewId))
  return { ok: true }
})
