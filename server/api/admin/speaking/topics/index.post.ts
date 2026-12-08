import { speakingTopics } from '../../../../database/schema'

// Adds a topic to the bank.
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const body = SpeakingTopicBody.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'A topic needs a title, a question, a category and a level' })
  const [row] = await useDb().insert(speakingTopics).values({ ...body.data, dailyOn: body.data.dailyOn || null, createdBy: admin.id }).returning()
  return row
})
