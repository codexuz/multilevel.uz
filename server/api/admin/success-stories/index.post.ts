import { sql } from 'drizzle-orm'
import { successStories } from '../../../database/schema'

// Writes up a learner's story (admins). A new one goes first.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { values, errors } = cleanSuccessInput((await readBody<Record<string, unknown>>(event)) ?? {})
  if (errors.length) throw createError({ statusCode: 400, message: errors[0] })
  const db = useDb()
  const [top] = await db.select({ n: sql<number>`coalesce(min(${successStories.sortOrder}), 1)::int` }).from(successStories)
  const [row] = await db.insert(successStories).values({ ...(values as typeof successStories.$inferInsert), sortOrder: (top?.n ?? 1) - 1 }).returning({ id: successStories.id })
  await clearResultsCache()
  return successStoryById(row!.id)
})
