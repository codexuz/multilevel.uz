import { eq } from 'drizzle-orm'
import { ads } from '../../../database/schema'

// A click on an ad (?p=placement): counted, then on to where the ad leads. Admins are not counted.
export default defineEventHandler(async (event) => {
  const id = adIdOf(event)
  const [ad] = await useDb().select({ linkUrl: ads.linkUrl }).from(ads).where(eq(ads.id, id)).limit(1)
  if (!ad) return sendRedirect(event, '/', 302)
  const p = getQuery(event).p
  const link = cleanAdLink(ad.linkUrl) ?? '/'
  if (isAdPlacement(p)) {
    const { key, counted } = await adViewerOf(event, null)
    if (counted) await countAd(id, p, key, 'clicks').catch(() => {})
  }
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseHeader(event, 'x-robots-tag', 'noindex, nofollow')
  return sendRedirect(event, link, 302)
})
