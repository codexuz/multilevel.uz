import { sql } from 'drizzle-orm'
import { guideVideos } from '../../../database/schema'

// A new video guide: { url (YouTube, Vimeo or a video file), title?, pages? } (admins). It goes last.
export default defineEventHandler(async (event): Promise<VideoGuide> => {
  const admin = await requireAdmin(event)
  const input = guideInput(await readBody(event), false)
  const db = useDb()
  const [{ next }] = await db.select({ next: sql<number>`coalesce(max(${guideVideos.position}), -1) + 1` }).from(guideVideos) as [{ next: number }]
  const [row] = await db.insert(guideVideos).values({ url: input.url!, title: input.title ?? null, pages: input.pages ?? [], position: Number(next) || 0, updatedById: admin.id }).returning()
  return guideView(row!)
})
