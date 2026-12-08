import { and, asc, eq } from 'drizzle-orm'
import { speakingTopics } from '../../database/schema'

// Topics a student can choose for a room they open (of one category).
export default defineEventHandler(async (event) => {
  await requireUser(event)
  await ensureSpeakingTopics()
  const category = String(getQuery(event).category || '')
  return useDb().select({ id: speakingTopics.id, title: speakingTopics.title, prompt: speakingTopics.prompt, level: speakingTopics.level, category: speakingTopics.category })
    .from(speakingTopics).where(and(eq(speakingTopics.active, true), ...(category ? [eq(speakingTopics.category, category)] : [])))
    .orderBy(asc(speakingTopics.level), asc(speakingTopics.title)).limit(200)
})
