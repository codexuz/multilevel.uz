import type { H3Event } from 'h3'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { stories, storyViews, users } from '../database/schema'
import { orderStories, storyCoverOf, storyFits, type AdminStory, type StoryCard, type StorySlide, type StoryViewer } from '../../shared/utils/stories'
import { areaOf } from '../../shared/utils/areas'

/** Who is looking: their part of the app, exam and the site's language now. */
export async function storyViewerOf(event: H3Event, locale: unknown): Promise<{ viewer: StoryViewer, userId: string, counted: boolean }> {
  const user = await requireUser(event)
  const lang = typeof locale === 'string' && ['uz', 'ru', 'en'].includes(locale) ? locale : null
  const [u] = await useDb().select({ exam: users.exam, locale: users.locale }).from(users).where(eq(users.id, user.id)).limit(1)
  const area = areaOf(user.role)
  return {
    viewer: { audience: area, exam: u?.exam ?? null, locale: lang ?? u?.locale ?? null },
    userId: user.id,
    counted: area !== 'admin'
  }
}

const LIVE = sql`${stories.active} and jsonb_array_length(${stories.slides}) > 0
  and (${stories.startsAt} is null or ${stories.startsAt} <= now())
  and (${stories.endsAt} is null or ${stories.endsAt} > now())`

/** The stories this person's home page shows, not seen first. */
export async function storiesFor(viewer: StoryViewer, userId: string): Promise<StoryCard[]> {
  const db = useDb()
  const rows = await db.select().from(stories).where(LIVE).orderBy(asc(stories.sortOrder), asc(stories.createdAt))
  const fit = rows.filter(r => storyFits(r, viewer))
  if (!fit.length) return []
  const seen = await db.select({ storyId: storyViews.storyId, seen: storyViews.seenSlides }).from(storyViews)
    .where(and(eq(storyViews.userId, userId), inArray(storyViews.storyId, fit.map(r => r.id))))
  const seenOf = new Map(seen.map(s => [s.storyId, s.seen]))
  return orderStories(fit.map(r => ({
    id: r.id,
    title: r.title,
    coverUrl: storyCoverOf(r.coverUrl, r.slides as StorySlide[]),
    slides: r.slides as StorySlide[],
    seen: seenOf.get(r.id) ?? [],
    updatedAt: r.updatedAt.toISOString()
  })))
}

/** A live story by id (null when gone, off or outside its dates). */
export async function liveStory(id: string) {
  const [row] = await useDb().select().from(stories).where(and(eq(stories.id, id), LIVE)).limit(1)
  return row ?? null
}

/** Marks a slide seen by this person (and, with `tap`, a link opened). */
export async function markStory(storyId: string, userId: string, slideId: string | null, tap = false) {
  const add = slideId ? sql`array[${slideId}]::text[]` : sql`'{}'::text[]`
  await useDb().insert(storyViews).values({ storyId, userId, seenSlides: slideId ? [slideId] : [], taps: tap ? 1 : 0 })
    .onConflictDoUpdate({
      target: [storyViews.storyId, storyViews.userId],
      set: {
        seenSlides: sql`(select coalesce(array_agg(distinct x), '{}') from unnest(${storyViews.seenSlides} || ${add}) x)`,
        taps: sql`${storyViews.taps} + ${tap ? 1 : 0}`,
        lastSeenAt: sql`now()`
      }
    })
}

/** Stories for the admins, with how each did. */
export async function listAdminStories(id?: string): Promise<AdminStory[]> {
  const db = useDb()
  const allIds = sql`(select coalesce(array_agg(e->>'id'), '{}') from jsonb_array_elements(${stories.slides}) e)`
  const rows = await db.select({
    s: stories,
    viewers: sql<number>`(select count(*)::int from ${storyViews} v where v.story_id = ${stories.id})`,
    completed: sql<number>`(select count(*)::int from ${storyViews} v where v.story_id = ${stories.id} and v.seen_slides @> ${allIds})`,
    taps: sql<number>`(select coalesce(sum(v.taps), 0)::int from ${storyViews} v where v.story_id = ${stories.id})`
  }).from(stories).where(id ? eq(stories.id, id) : undefined).orderBy(asc(stories.sortOrder), asc(stories.createdAt))
  return rows.map(({ s, viewers, completed, taps }) => ({
    id: s.id,
    title: s.title,
    cover: s.coverUrl,
    coverUrl: storyCoverOf(s.coverUrl, s.slides as StorySlide[]),
    slides: s.slides as StorySlide[],
    audiences: s.audiences as AdminStory['audiences'],
    exams: s.exams,
    locales: s.locales,
    startsAt: s.startsAt?.toISOString() ?? null,
    endsAt: s.endsAt?.toISOString() ?? null,
    active: s.active,
    sortOrder: s.sortOrder,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    viewers,
    completed,
    taps
  }))
}

/** The story id in the route, or 404. */
export function storyIdOf(event: H3Event) {
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, message: 'Story not found' })
  return id
}
