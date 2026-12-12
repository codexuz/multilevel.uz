import { eq } from 'drizzle-orm'
import { successStories } from '../../../database/schema'

// Puts the success stories in a new order (admins): { ids } first to last.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const body = await readBody<{ ids?: unknown }>(event)
  const ids = Array.isArray(body?.ids) ? body.ids.filter(isGroupId) : []
  const db = useDb()
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.update(successStories).set({ sortOrder: i }).where(eq(successStories.id, id))
  })
  await clearResultsCache()
  return allSuccessStories()
})
