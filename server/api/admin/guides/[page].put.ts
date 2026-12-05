import { videoGuides } from '../../../database/schema'

// Sets a main page's video guide: { url (YouTube, Vimeo or a video file), title? }.
export default defineEventHandler(async (event): Promise<VideoGuide> => {
  const admin = await requireAdmin(event)
  const page = getRouterParam(event, 'page')
  if (!isGuidePage(page)) throw createError({ statusCode: 404, message: 'No such page' })
  const body = (await readBody(event)) ?? {}
  const url = cleanGuideUrl(body.url)
  if (!url) throw createError({ statusCode: 400, message: 'Give a video link that starts with https://' })
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : null
  const values = { page, url, title, updatedById: admin.id, updatedAt: new Date() }
  const [row] = await useDb().insert(videoGuides).values(values)
    .onConflictDoUpdate({ target: videoGuides.page, set: { url, title, updatedById: admin.id, updatedAt: values.updatedAt } })
    .returning()
  return { page, url: row!.url, title: row!.title, updatedAt: row!.updatedAt.toISOString() }
})
