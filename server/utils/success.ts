import { asc, eq, sql } from 'drizzle-orm'
import { successStories } from '../database/schema'

/**
 * The landing page's results: numbers counted from the database as they are, and the learners'
 * stories an admin has written up (with their permission). Nothing here is made up: a number too
 * small to mean anything is left out rather than rounded up.
 */

export interface SuccessStory {
  id: string
  name: string
  photoUrl: string | null
  avatarUrl: string | null
  exam: 'IELTS' | 'MULTILEVEL'
  before: string | null
  after: string
  period: string | null
  quote: string | null
  locales: string[]
  active: boolean
  sortOrder: number
}

export interface PublicResults {
  learners: number
  sections: number
  /** Learners who sat a whole section of the same skill twice or more: their average gain from first to latest. */
  gains: { exam: 'IELTS' | 'MULTILEVEL', avg: number, people: number }[]
  stories: SuccessStory[]
}

/** Fewest learners behind an average before it is shown. */
export const MIN_GAIN_PEOPLE = 30

const toStory = (r: typeof successStories.$inferSelect): SuccessStory => ({
  id: r.id, name: r.name, photoUrl: r.photoUrl, avatarUrl: r.avatarUrl, exam: r.exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL', before: r.before, after: r.after,
  period: r.period, quote: r.quote, locales: r.locales, active: r.active, sortOrder: r.sortOrder
})

export async function allSuccessStories() {
  const rows = await useDb().select().from(successStories).orderBy(asc(successStories.sortOrder), asc(successStories.createdAt))
  return rows.map(toStory)
}

/** The landing page's numbers and stories, for a language. Cached for ten minutes. */
export const publicResults = defineCachedFunction(async (locale: string): Promise<PublicResults> => {
  const db = useDb()
  const counts = await db.execute(sql`
    select
      (select count(distinct user_id)::int from attempts) as learners,
      (select count(*)::int from attempts where part_number is null) as sections`)
  const c = (counts as any).rows?.[0] ?? (counts as any)[0] ?? {}
  // Whole sections, one row per learner, exam and skill: the first result and the latest.
  const gains = await db.execute(sql`
    with scored as (
      select user_id, exam, skill, submitted_at,
        case when exam = 'IELTS' then band::numeric else score::numeric end as v
      from attempts
      where part_number is null and (case when exam = 'IELTS' then band is not null else score is not null end)
    ), firsts as (
      select user_id, exam, skill, count(*) as n,
        (array_agg(v order by submitted_at asc))[1] as first,
        (array_agg(v order by submitted_at desc))[1] as last
      from scored group by user_id, exam, skill
    ), per_user as (
      select user_id, exam, avg(last - first) as gain from firsts where n >= 2 group by user_id, exam
    )
    select exam, avg(gain)::float as avg, count(*)::int as people from per_user group by exam`)
  const gainRows: any[] = (gains as any).rows ?? (gains as any)
  const stories = (await allSuccessStories()).filter(s => s.active && (!s.locales.length || s.locales.includes(locale)))
  return {
    learners: Number(c.learners ?? 0),
    sections: Number(c.sections ?? 0),
    gains: gainRows
      .filter(g => g.people >= MIN_GAIN_PEOPLE && g.avg > 0)
      .map(g => ({ exam: g.exam === 'IELTS' ? 'IELTS' as const : 'MULTILEVEL' as const, avg: g.exam === 'IELTS' ? Math.round(g.avg * 10) / 10 : Math.round(g.avg), people: g.people })),
    stories
  }
}, { maxAge: 600, name: 'public-results', getKey: (locale: string) => locale })

/** A story's fields from an admin's form; `partial` for a change. */
export function cleanSuccessInput(body: Record<string, unknown>, partial = false) {
  const values: Partial<typeof successStories.$inferInsert> = {}
  const errors: string[] = []
  const text = (key: string, max: number, required: boolean) => {
    if (!(key in body)) {
      if (required && !partial) errors.push(`${key} is required`)
      return undefined
    }
    const v = typeof body[key] === 'string' ? (body[key] as string).trim().slice(0, max) : ''
    if (required && !v) errors.push(`${key} is required`)
    return v || null
  }
  const name = text('name', 80, true)
  if (name !== undefined) values.name = name!
  const before = text('before', 24, false)
  if (before !== undefined) values.before = before
  // The result: needed when there is no poster to show it.
  const after = text('after', 24, false)
  if (after !== undefined) values.after = after ?? ''
  const period = text('period', 40, false)
  if (period !== undefined) values.period = period
  const quote = text('quote', 400, false)
  if (quote !== undefined) values.quote = quote
  for (const key of ['photoUrl', 'avatarUrl'] as const) {
    if (!(key in body)) continue
    const url = typeof body[key] === 'string' ? (body[key] as string).trim() : ''
    if (url && !/^(https?:\/\/|\/)/.test(url)) errors.push(`${key} must be a link`)
    values[key] = url || null
  }
  if ('exam' in body || !partial) {
    if (body.exam !== 'IELTS' && body.exam !== 'MULTILEVEL') errors.push('exam must be IELTS or MULTILEVEL')
    else values.exam = body.exam
  }
  if (!partial && !values.photoUrl && !values.quote) errors.push('Add a poster or a quote')
  if ('locales' in body) {
    const list = Array.isArray(body.locales) ? body.locales.filter((l): l is string => typeof l === 'string' && ['uz', 'ru', 'en'].includes(l)) : []
    values.locales = [...new Set(list)]
  }
  if ('active' in body) values.active = body.active === true
  if ('sortOrder' in body && Number.isFinite(Number(body.sortOrder))) values.sortOrder = Math.round(Number(body.sortOrder))
  return { values, errors }
}

export async function successStoryById(id: string) {
  const [row] = await useDb().select().from(successStories).where(eq(successStories.id, id)).limit(1)
  return row ? toStory(row) : null
}

/** Drops the cached results so a changed story shows at once. */
export async function clearResultsCache() {
  const cache = useStorage('cache')
  const keys = await cache.getKeys('nitro:functions:public-results')
  await Promise.all(keys.map(k => cache.removeItem(k)))
}
