import { eq } from 'drizzle-orm'
import { successStories } from '../../../database/schema'

// Deletes a success story (admins).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id')
  if (!isGroupId(id)) throw createError({ statusCode: 404, message: 'Story not found' })
  await useDb().delete(successStories).where(eq(successStories.id, id))
  await clearResultsCache()
  return { ok: true }
})
