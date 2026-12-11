import { asc } from 'drizzle-orm'
import { guideVideos } from '../database/schema'

/** A stored guide, as the app sends it. */
export function guideView(r: typeof guideVideos.$inferSelect): VideoGuide {
  return { id: r.id, title: r.title, url: r.url, pages: cleanGuidePages(r.pages), position: r.position, updatedAt: r.updatedAt.toISOString() }
}

export async function listGuides(): Promise<VideoGuide[]> {
  const rows = await useDb().select().from(guideVideos).orderBy(asc(guideVideos.position), asc(guideVideos.createdAt))
  return rows.map(guideView)
}

/**
 * What an admin sent for a guide: { url, title?, pages? }. With `partial` (an edit) only the fields
 * given change; a new guide needs its link.
 */
export function guideInput(body: any, partial: boolean) {
  const out: { url?: string, title?: string | null, pages?: string[] } = {}
  if (!partial || body?.url !== undefined) {
    const url = cleanGuideUrl(body?.url)
    if (!url) throw createError({ statusCode: 400, message: 'Give a video link that starts with https://' })
    out.url = url
  }
  if (!partial || body?.title !== undefined) {
    out.title = typeof body?.title === 'string' && body.title.trim() ? body.title.trim().slice(0, GUIDE_TITLE_MAX) : null
  }
  if (!partial || body?.pages !== undefined) out.pages = cleanGuidePages(body?.pages)
  return out
}

/** Whether a route's id can be a guide's id (a UUID), so a bad one is a 404 and not a database error. */
export const isGuideId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
