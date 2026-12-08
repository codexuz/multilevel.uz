import { eq } from 'drizzle-orm'
import { speakingTopics } from '../../../../database/schema'

// Deletes a topic (rooms that used it keep their title).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  await useDb().delete(speakingTopics).where(eq(speakingTopics.id, getRouterParam(event, 'id')!))
  return { ok: true }
})
