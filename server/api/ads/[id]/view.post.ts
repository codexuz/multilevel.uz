import { eq } from 'drizzle-orm'
import { ads } from '../../../database/schema'

// An ad was seen: at least half of it on screen for a second ({ placement }). Admins are not counted.
export default defineEventHandler(async (event) => {
  const id = adIdOf(event)
  const body = (await readBody<{ placement?: unknown, lang?: unknown }>(event)) ?? {}
  if (!isAdPlacement(body.placement)) throw createError({ statusCode: 400, message: 'No such ad place' })
  const [ad] = await useDb().select({ id: ads.id }).from(ads).where(eq(ads.id, id)).limit(1)
  if (!ad) throw createError({ statusCode: 404, message: 'Ad not found' })
  const { key, counted } = await adViewerOf(event, body.lang)
  if (counted) await countAd(id, body.placement, key, 'views')
  return { ok: true }
})
