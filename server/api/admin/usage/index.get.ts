import { sql } from 'drizzle-orm'

/**
 * Usage: the time students and teachers spend in the app over the last 7, 30 or 90 Tashkent days,
 * beside the period before; time and people per day, per feature and per page, and the people who
 * spend the most. ?role=student|teacher narrows it to one part (admins are never counted).
 */
type Rows<T> = T[]

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const days = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30
  const role = q.role === 'student' || q.role === 'teacher' ? q.role : 'all'
  const db = useDb()
  const run = <T>(query: ReturnType<typeof sql>) => db.execute(query).then(r => [...(r as unknown as Rows<T>)])

  const today = sql`(now() at time zone 'Asia/Tashkent')::date`
  const from = sql`(${today} - ${days - 1}::int)`
  const prevFrom = sql`(${today} - ${2 * days - 1}::int)`
  const who = usageRoleFilter(role)

  const [daily, totals, byUserPath] = await Promise.all([
    run<{ day: string, seconds: number, users: number }>(sql`
      with d as (select generate_series(${from}, ${today}, interval '1 day')::date as day)
      select to_char(d.day, 'YYYY-MM-DD') as day,
        coalesce(sum(x.seconds), 0)::int as seconds,
        count(distinct x.user_id) filter (where x.seconds > 0)::int as users
      from d left join (select ud.* from usage_daily ud join users u on u.id = ud.user_id where ${who}) x on x.day = d.day
      group by d.day order by d.day`),
    run<{ period: 'now' | 'before', seconds: number, views: number, users: number, userDays: number }>(sql`
      with p as (select 'now' as period, ${from} as a, ${today} as b union all select 'before', ${prevFrom}, ${from} - 1)
      select p.period,
        coalesce(sum(ud.seconds), 0)::int as seconds,
        coalesce(sum(ud.views), 0)::int as views,
        count(distinct ud.user_id) filter (where ud.seconds > 0)::int as users,
        count(distinct (ud.user_id, ud.day)) filter (where ud.seconds > 0)::int as "userDays"
      from p left join (select ud.* from usage_daily ud join users u on u.id = ud.user_id where ${who}) ud on ud.day between p.a and p.b
      group by p.period`),
    run<{ userId: string, path: string, seconds: number, views: number }>(sql`
      select ud.user_id as "userId", ud.path, sum(ud.seconds)::int as seconds, sum(ud.views)::int as views
      from usage_daily ud join users u on u.id = ud.user_id
      where ud.day >= ${from} and ${who}
      group by ud.user_id, ud.path`)
  ])

  const pair = (k: 'seconds' | 'views' | 'users' | 'userDays') => ({
    now: totals.find(t => t.period === 'now')?.[k] ?? 0,
    before: totals.find(t => t.period === 'before')?.[k] ?? 0
  })
  const s = pair('seconds')
  const ud = pair('userDays')

  const { features, pages, people } = summarizeUsage(byUserPath)
  const top = people.slice(0, 100)
  const ids = top.map(p => p.userId)
  const info = ids.length
    ? await run<{ id: string, name: string | null, email: string | null, role: string, days: number, lastDay: string }>(sql`
        select u.id, u.name, u.email, u.role,
          count(distinct ud.day) filter (where ud.seconds > 0)::int as days,
          to_char(max(ud.day), 'YYYY-MM-DD') as "lastDay"
        from users u join usage_daily ud on ud.user_id = u.id and ud.day >= ${from}
        where u.id in (${sql.join(ids.map(id => sql`${id}::uuid`), sql`, `)})
        group by u.id`)
    : []
  const byId = new Map(info.map(i => [i.id, i]))

  return {
    days,
    role,
    kpis: {
      seconds: s,
      users: pair('users'),
      views: pair('views'),
      // Minutes a person spends on a day they use the app.
      perDay: { now: ud.now ? Math.round(s.now / ud.now / 60) : 0, before: ud.before ? Math.round(s.before / ud.before / 60) : 0 }
    },
    daily,
    features,
    pages: pages.slice(0, 50),
    users: top.map((p) => {
      const i = byId.get(p.userId)
      return { id: p.userId, name: i?.name || i?.email || 'User', role: i?.role ?? 'student', seconds: p.seconds, views: p.views, days: i?.days ?? 0, lastDay: i?.lastDay ?? null, topFeature: p.topFeature }
    })
  }
})
