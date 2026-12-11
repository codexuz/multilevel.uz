import { eq } from 'drizzle-orm'
import { guideVideos } from '../../../database/schema'

// Changes a video guide: any of { url, title, pages } (admins).
export default defineEventHandler(async (event): Promise<VideoGuide> => {
  const admin = await requireAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!isGuideId(id)) throw createError({ statusCode: 404, message: 'Guide not found' })
  const input = guideInput(await readBody(event), true)
  const [row] = await useDb().update(guideVideos).set({ ...input, updatedById: admin.id, updatedAt: new Date() }).where(eq(guideVideos.id, id)).returning()
  if (!row) throw createError({ statusCode: 404, message: 'Guide not found' })
  return guideView(row)
})
