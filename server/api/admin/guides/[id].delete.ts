import { eq } from 'drizzle-orm'
import { guideVideos } from '../../../database/schema'

// Removes a video guide from every page it was on (admins).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!isGuideId(id)) throw createError({ statusCode: 404, message: 'Guide not found' })
  const [row] = await useDb().delete(guideVideos).where(eq(guideVideos.id, id)).returning({ id: guideVideos.id })
  if (!row) throw createError({ statusCode: 404, message: 'Guide not found' })
  return { ok: true }
})
