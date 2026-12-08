import { and, eq, ne } from 'drizzle-orm'
import { speakingTopics } from '../../../../database/schema'

// Edits a topic (or sets it as a day's Daily Topic, or turns it off).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id')!
  const body = SpeakingTopicBody.partial().safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Check the topic' })
  const db = useDb()
  if (body.data.dailyOn) await db.update(speakingTopics).set({ dailyOn: null }).where(and(eq(speakingTopics.dailyOn, body.data.dailyOn), ne(speakingTopics.id, id)))
  const [row] = await db.update(speakingTopics).set({ ...body.data, ...(body.data.dailyOn === '' ? { dailyOn: null } : {}), updatedAt: new Date() }).where(eq(speakingTopics.id, id)).returning()
  if (!row) throw createError({ statusCode: 404, message: 'Topic not found' })
  return row
})
