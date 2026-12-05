import { videoGuides } from '../database/schema'

// The video guides of the student app's main pages, for anyone (the page's button shows when there is one).
export default defineEventHandler(async (): Promise<VideoGuide[]> => {
  const rows = await useDb().select().from(videoGuides)
  return rows
    .filter(r => isGuidePage(r.page))
    .map(r => ({ page: r.page as GuidePage, url: r.url, title: r.title, updatedAt: r.updatedAt.toISOString() }))
})
