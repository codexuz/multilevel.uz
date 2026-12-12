import { sql } from 'drizzle-orm'
import { stories } from '../../../database/schema'

// Makes a story (admins). A new story goes first in the row.
export default defineEventHandler(async (event): Promise<AdminStory> => {
  const admin = await requireAdmin(event)
  const { values, errors } = cleanStoryInput((await readBody<Record<string, unknown>>(event)) ?? {})
  if (errors.length) throw createError({ statusCode: 400, message: errors[0] })
  const db = useDb()
  const [top] = await db.select({ n: sql<number>`coalesce(min(${stories.sortOrder}), 1)::int` }).from(stories)
  const [row] = await db.insert(stories).values({ ...(values as typeof stories.$inferInsert), sortOrder: (top?.n ?? 1) - 1, createdById: admin.id }).returning({ id: stories.id })
  return (await listAdminStories(row!.id))[0]!
})
