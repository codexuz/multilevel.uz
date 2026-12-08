import { asc } from 'drizzle-orm'
import { speakingTopics } from '../../../../database/schema'

// Every topic in the bank, for moderators.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  await ensureSpeakingTopics()
  return useDb().select().from(speakingTopics).orderBy(asc(speakingTopics.category), asc(speakingTopics.level), asc(speakingTopics.title))
})
