import type { H3Event } from 'h3'
import { randomUUID } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { adDaily, adViewers, ads, orders, users } from '../database/schema'
import { adFits, isExternalAdLink, type AdCard, type AdViewer, type AdminAd } from '../../shared/utils/ads'
import { areaOf } from '../../shared/utils/areas'

/**
 * Serving ads: which ad a slot shows to whom, and counting what was seen and clicked. A person is
 * their user id, or for a visitor not signed in a random id kept in the `adv` cookie for a year.
 * Admins see ads (to check them) but what they see and click is not counted.
 */

const TODAY = sql`(now() at time zone 'Asia/Tashkent')::date`
/** Views of one ad by one person in a day beyond this are not counted (reloading a page over and over). */
const MAX_COUNTED_VIEWS = 30
const ADV_COOKIE = 'adv'

type AdRow = typeof ads.$inferSelect

/** Who is looking: their part of the app, exam, the site's language now, and whether they bought anything. */
export async function adViewerOf(event: H3Event, locale: unknown): Promise<{ viewer: AdViewer, key: string, counted: boolean }> {
  const user = await optionalUser(event)
  const lang = typeof locale === 'string' && ['uz', 'ru', 'en'].includes(locale) ? locale : null
  if (!user) {
    let key = getCookie(event, ADV_COOKIE)
    if (!key || !/^[0-9a-f-]{36}$/.test(key)) {
      key = randomUUID()
      setCookie(event, ADV_COOKIE, key, { maxAge: 60 * 60 * 24 * 365, httpOnly: true, sameSite: 'lax', secure: !import.meta.dev, path: '/' })
    }
    return { viewer: { audience: 'guest', exam: null, locale: lang, paying: false }, key: `g:${key}`, counted: true }
  }
  const db = useDb()
  const [u] = await db.select({ exam: users.exam, locale: users.locale }).from(users).where(eq(users.id, user.id)).limit(1)
  const [paid] = await db.select({ n: sql<number>`count(*)::int` }).from(orders)
    .where(and(eq(orders.userId, user.id), eq(orders.status, 'PAID'), sql`${orders.amountUzs} > 0`))
  const area = areaOf(user.role)
  return {
    viewer: { audience: area === 'admin' ? 'admin' : area, exam: u?.exam ?? null, locale: lang ?? u?.locale ?? null, paying: (paid?.n ?? 0) > 0 },
    key: user.id,
    counted: area !== 'admin'
  }
}

export const adCardOf = (a: AdRow): AdCard => ({
  id: a.id,
  kind: a.kind === 'HOUSE' ? 'HOUSE' : 'SPONSOR',
  title: a.title,
  body: a.body,
  imageUrl: a.imageUrl,
  linkUrl: a.linkUrl,
  ctaLabel: a.ctaLabel,
  external: isExternalAdLink(a.linkUrl)
})

/**
 * The ad a slot shows: running now, in this place, aimed at this person, not over their daily limit
 * and not hidden by them today. The highest priority wins; among equals the one they saw least today,
 * then by chance.
 */
export async function pickAd(placement: string, viewer: AdViewer, key: string, skip: string[] = []): Promise<AdCard | null> {
  const db = useDb()
  const rows = await db.select({ ad: ads, seen: sql<number>`coalesce(${adViewers.views}, 0)::int` })
    .from(ads)
    .leftJoin(adViewers, and(eq(adViewers.adId, ads.id), eq(adViewers.viewer, key), sql`${adViewers.day} = ${TODAY}`))
    .where(and(
      eq(ads.active, true),
      sql`${placement} = any(${ads.placements})`,
      sql`(${ads.startsAt} is null or ${ads.startsAt} <= now())`,
      sql`(${ads.endsAt} is null or ${ads.endsAt} > now())`
    ))
  const fit = rows
    .filter(r => !skip.includes(r.ad.id))
    .filter(r => adFits(r.ad, viewer))
    .filter(r => viewer.audience === 'admin' || !r.ad.dailyCap || r.seen < r.ad.dailyCap)
  if (!fit.length) return null
  const best = Math.max(...fit.map(r => r.ad.priority))
  const top = fit.filter(r => r.ad.priority === best)
  const least = Math.min(...top.map(r => r.seen))
  const pool = top.filter(r => r.seen === least)
  return adCardOf(pool[Math.floor(Math.random() * pool.length)]!.ad)
}

/** Counts an ad seen on screen (`views`) or clicked (`clicks`) in a place, by a person. */
export async function countAd(adId: string, placement: string, key: string, what: 'views' | 'clicks') {
  const db = useDb()
  const [mine] = await db.insert(adViewers)
    .values({ adId, viewer: key, day: TODAY as unknown as string, views: what === 'views' ? 1 : 0, clicks: what === 'clicks' ? 1 : 0 })
    .onConflictDoUpdate({
      target: [adViewers.adId, adViewers.viewer, adViewers.day],
      set: what === 'views' ? { views: sql`${adViewers.views} + 1` } : { clicks: sql`${adViewers.clicks} + 1` }
    })
    .returning({ views: adViewers.views, clicks: adViewers.clicks })
  // Past a few dozen a day from one person, more are not counted in the totals.
  if (mine && mine[what] > MAX_COUNTED_VIEWS) return
  await db.insert(adDaily)
    .values({ adId, day: TODAY as unknown as string, placement, views: what === 'views' ? 1 : 0, clicks: what === 'clicks' ? 1 : 0 })
    .onConflictDoUpdate({
      target: [adDaily.adId, adDaily.day, adDaily.placement],
      set: what === 'views' ? { views: sql`${adDaily.views} + 1` } : { clicks: sql`${adDaily.clicks} + 1` }
    })
}

/** Ads as the admins list them, each with its views, clicks and how many people saw it. */
export async function listAdminAds(id?: string): Promise<AdminAd[]> {
  const db = useDb()
  const rows = await db.select({
    ad: ads,
    views: sql<number>`(select coalesce(sum(d.views), 0)::int from ${adDaily} d where d.ad_id = ${ads.id})`,
    clicks: sql<number>`(select coalesce(sum(d.clicks), 0)::int from ${adDaily} d where d.ad_id = ${ads.id})`,
    reach: sql<number>`(select count(distinct v.viewer)::int from ${adViewers} v where v.ad_id = ${ads.id} and v.views > 0)`
  }).from(ads).where(id ? eq(ads.id, id) : undefined).orderBy(sql`${ads.createdAt} desc`)
  return rows.map(({ ad: a, views, clicks, reach }) => ({
    ...adCardOf(a),
    advertiser: a.advertiser,
    placements: a.placements,
    audiences: a.audiences as AdminAd['audiences'],
    exams: a.exams,
    locales: a.locales,
    buyers: (a.buyers as AdminAd['buyers']) ?? 'ALL',
    startsAt: a.startsAt?.toISOString() ?? null,
    endsAt: a.endsAt?.toISOString() ?? null,
    active: a.active,
    priority: a.priority,
    dailyCap: a.dailyCap,
    createdAt: a.createdAt.toISOString(),
    views,
    clicks,
    reach
  }))
}

/** A route's ad id, or a 404. */
export function adIdOf(event: H3Event) {
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw createError({ statusCode: 404, message: 'Ad not found' })
  return id
}

/** An ad's views and clicks per day and place, and how many people saw and clicked it. */
export async function adStats(adId: string) {
  const db = useDb()
  const rows = await db.select({ day: adDaily.day, placement: adDaily.placement, views: adDaily.views, clicks: adDaily.clicks })
    .from(adDaily).where(eq(adDaily.adId, adId)).orderBy(adDaily.day, adDaily.placement)
  const [people] = await db.select({
    reach: sql<number>`count(distinct ${adViewers.viewer}) filter (where ${adViewers.views} > 0)::int`,
    clickers: sql<number>`count(distinct ${adViewers.viewer}) filter (where ${adViewers.clicks} > 0)::int`
  }).from(adViewers).where(eq(adViewers.adId, adId))
  return { rows, reach: people?.reach ?? 0, clickers: people?.clickers ?? 0 }
}
