import { eq } from 'drizzle-orm'
import { videoGuides } from '../../../database/schema'

// Takes a main page's video guide away; its button goes with it.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const page = getRouterParam(event, 'page')
  if (!isGuidePage(page)) throw createError({ statusCode: 404, message: 'No such page' })
  await useDb().delete(videoGuides).where(eq(videoGuides.page, page))
  return { ok: true }
})
