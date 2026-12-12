import { eq } from 'drizzle-orm'
import { stories } from '../../../database/schema'

// Changes a story (admins): any of its fields.
export default defineEventHandler(async (event): Promise<AdminStory> => {
  await requireAdmin(event)
  const id = storyIdOf(event)
  const { values, errors } = cleanStoryInput((await readBody<Record<string, unknown>>(event)) ?? {}, true)
  if (errors.length) throw createError({ statusCode: 400, message: errors[0] })
  const [row] = await useDb().update(stories).set({ ...(values as Partial<typeof stories.$inferInsert>), updatedAt: new Date() })
    .where(eq(stories.id, id)).returning({ id: stories.id })
  if (!row) throw createError({ statusCode: 404, message: 'Story not found' })
  return (await listAdminStories(id))[0]!
})
