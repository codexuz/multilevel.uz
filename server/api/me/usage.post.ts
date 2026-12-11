import { sql } from 'drizzle-orm'
import { usageDaily } from '../../database/schema'

/**
 * Time spent in the app, sent by the page every minute: { items: [{ p: page, s: seconds, v: views }] }.
 * Added to today's (Tashkent) totals; at most a day's seconds per page. Admins are not counted.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  if (user.role === 'admin') return { ok: true }
  const body = (await readBody<{ items?: unknown }>(event)) ?? {}
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 30)
  const rows = new Map<string, { s: number, v: number }>()
  for (const it of items as { p?: unknown, s?: unknown, v?: unknown }[]) {
    const p = typeof it?.p === 'string' ? it.p : ''
    if (!USAGE_PATH_RE.test(p)) continue
    const s = Math.max(0, Math.min(900, Math.round(Number(it.s) || 0)))
    const v = Math.max(0, Math.min(50, Math.round(Number(it.v) || 0)))
    if (!s && !v) continue
    const e = rows.get(p) ?? { s: 0, v: 0 }
    rows.set(p, { s: e.s + s, v: e.v + v })
  }
  if (!rows.size) return { ok: true }
  const day = sql`(now() at time zone 'Asia/Tashkent')::date`
  await useDb().insert(usageDaily)
    .values([...rows].map(([path, e]) => ({ userId: user.id, day: day as unknown as string, path, seconds: e.s, views: e.v })))
    .onConflictDoUpdate({
      target: [usageDaily.userId, usageDaily.day, usageDaily.path],
      set: {
        seconds: sql`least(${usageDaily.seconds} + excluded.seconds, 86400)`,
        views: sql`${usageDaily.views} + excluded.views`
      }
    })
  return { ok: true }
})
