import { sql } from 'drizzle-orm'

/** One person's time in the app over the last 7, 30 or 90 days: per day, per feature and per page (admins). */
type Rows<T> = T[]

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw createError({ statusCode: 404, message: 'User not found' })
  const days = [7, 30, 90].includes(Number(getQuery(event).days)) ? Number(getQuery(event).days) : 30
  const db = useDb()
  const run = <T>(query: ReturnType<typeof sql>) => db.execute(query).then(r => [...(r as unknown as Rows<T>)])
  const today = sql`(now() at time zone 'Asia/Tashkent')::date`
  const from = sql`(${today} - ${days - 1}::int)`

  const [user] = await run<{ id: string, name: string | null, email: string | null, role: string }>(sql`select id, name, email, role from users where id = ${id}::uuid`)
  if (!user) throw createError({ statusCode: 404, message: 'User not found' })
  const [daily, rows] = await Promise.all([
    run<{ day: string, seconds: number }>(sql`
      with d as (select generate_series(${from}, ${today}, interval '1 day')::date as day)
      select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(sum(ud.seconds), 0)::int as seconds
      from d left join usage_daily ud on ud.day = d.day and ud.user_id = ${id}::uuid
      group by d.day order by d.day`),
    run<{ userId: string, path: string, seconds: number, views: number }>(sql`
      select user_id as "userId", path, sum(seconds)::int as seconds, sum(views)::int as views
      from usage_daily where user_id = ${id}::uuid and day >= ${from} group by user_id, path`)
  ])
  const { features, pages } = summarizeUsage(rows)
  return {
    user: { id: user.id, name: user.name || user.email || 'User', email: user.email, role: user.role },
    days,
    daily,
    seconds: daily.reduce((n, d) => n + d.seconds, 0),
    activeDays: daily.filter(d => d.seconds > 0).length,
    features: features.map(({ users: _, ...f }) => f),
    pages: pages.slice(0, 30).map(({ users: _, ...p }) => p)
  }
})
