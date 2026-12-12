/**
 * Stories: rings at the top of the student and teacher home pages that open full screen, like
 * Instagram's, with a cube turn between stories. Admins make them; each is a run of photo or video
 * slides, every slide with an optional caption and link.
 */

export type StorySlideKind = 'IMAGE' | 'VIDEO'

export interface StorySlide {
  id: string
  kind: StorySlideKind
  url: string
  /** How long a photo stays, in ms; 0 for a video (it plays to its end, a minute at most). */
  duration: number
  caption: string | null
  linkUrl: string | null
  linkLabel: string | null
}

/** A story as the home page gets it. */
export interface StoryCard {
  id: string
  title: string
  /** The ring's picture: the cover, or the first photo. */
  coverUrl: string | null
  slides: StorySlide[]
  /** The slides this person has seen. */
  seen: string[]
  updatedAt: string
}

export type StoryAudience = 'student' | 'teacher'

/** A story as the admins see it, with how it did. */
export interface AdminStory extends Omit<StoryCard, 'seen'> {
  cover: string | null
  audiences: StoryAudience[]
  exams: string[]
  locales: string[]
  startsAt: string | null
  endsAt: string | null
  active: boolean
  sortOrder: number
  createdAt: string
  /** People who opened it, who saw every slide, and link taps. */
  viewers: number
  completed: number
  taps: number
}

export const STORY_TITLE_MAX = 24
export const STORY_CAPTION_MAX = 200
export const STORY_LINK_LABEL_MAX = 24
export const STORY_MAX_SLIDES = 20
export const STORY_IMAGE_MS = { min: 3000, max: 15000, default: 5000 }
/** A video plays to its end, but no longer than this. */
export const STORY_VIDEO_MAX_MS = 60000

export const STORY_AUDIENCES: { key: StoryAudience, label: string }[] = [
  { key: 'student', label: 'Students' },
  { key: 'teacher', label: 'Teachers' }
]

const VIDEO_EXT = /\.(mp4|webm|mov|m4v)(\?|#|$)/i
/** Whether a media link is a video, by its file name. */
export const looksLikeVideo = (url: string) => VIDEO_EXT.test(url)

/** A photo or video link: http(s), or a file of the site. */
export function cleanStoryMedia(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s || s.length > 1000) return null
  if (s.startsWith('/') && !s.startsWith('//') && !/\s/.test(s)) return s
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

/** Where a slide's link goes: https (or http) off the site, or a page of the site. */
export const cleanStoryLink = cleanStoryMedia
export const isExternalStoryLink = (link: string) => !link.startsWith('/')

const newId = () => globalThis.crypto.randomUUID()
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

/** One slide from the editor, checked; null when it has no usable picture or video. */
export function cleanSlide(raw: unknown): StorySlide | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const url = cleanStoryMedia(r.url)
  if (!url) return null
  const kind: StorySlideKind = r.kind === 'VIDEO' || r.kind === 'IMAGE' ? r.kind : looksLikeVideo(url) ? 'VIDEO' : 'IMAGE'
  const ms = Math.round(Number(r.duration) || STORY_IMAGE_MS.default)
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const linkUrl = r.linkUrl ? cleanStoryLink(r.linkUrl) : null
  return {
    id: isId(r.id) ? r.id : newId(),
    kind,
    url,
    duration: kind === 'VIDEO' ? 0 : Math.max(STORY_IMAGE_MS.min, Math.min(STORY_IMAGE_MS.max, ms)),
    caption: text(r.caption, STORY_CAPTION_MAX),
    linkUrl,
    linkLabel: linkUrl ? text(r.linkLabel, STORY_LINK_LABEL_MAX) : null
  }
}

/** What an admin may set on a story, checked; `partial` leaves out what was not sent. */
export function cleanStoryInput(body: Record<string, unknown>, partial = false) {
  const errors: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in body
  const list = <T extends string>(k: string, allowed: readonly T[]) =>
    allowed.filter(a => Array.isArray(body[k]) && (body[k] as unknown[]).includes(a))
  const when = (k: string) => {
    const v = body[k]
    if (v == null || v === '') return null
    const d = new Date(String(v))
    if (Number.isNaN(d.getTime())) {
      errors.push(`${k} is not a date`)
      return null
    }
    return d
  }

  if (has('title')) {
    out.title = typeof body.title === 'string' ? body.title.trim().slice(0, STORY_TITLE_MAX) : ''
    if (!out.title) errors.push('Give the story a name')
  }
  if (has('coverUrl')) {
    out.coverUrl = body.coverUrl ? cleanStoryMedia(body.coverUrl) : null
    if (body.coverUrl && !out.coverUrl) errors.push('The cover must be a link to a picture')
  }
  if (has('slides')) {
    const raw = Array.isArray(body.slides) ? body.slides : []
    const slides = raw.slice(0, STORY_MAX_SLIDES).map(cleanSlide)
    if (slides.some(s => !s)) errors.push('Every slide needs a photo or a video')
    const ok = slides.filter((s): s is StorySlide => !!s)
    const ids = new Set<string>()
    for (const s of ok) {
      if (ids.has(s.id)) s.id = newId()
      ids.add(s.id)
    }
    if (!ok.length) errors.push('Add at least one slide')
    out.slides = ok
  }
  if (has('audiences')) out.audiences = list('audiences', STORY_AUDIENCES.map(a => a.key))
  if (has('exams')) out.exams = list('exams', ['MULTILEVEL', 'IELTS'] as const)
  if (has('locales')) out.locales = list('locales', ['uz', 'ru', 'en'] as const)
  if (has('startsAt')) out.startsAt = when('startsAt')
  if (has('endsAt')) out.endsAt = when('endsAt')
  if (out.startsAt && out.endsAt && (out.endsAt as Date) <= (out.startsAt as Date)) errors.push('The end must come after the start')
  if (has('active')) out.active = body.active !== false
  return { values: out, errors }
}

/** The ring's picture: the cover, else the first photo. */
export const storyCoverOf = (cover: string | null, slides: StorySlide[]) => cover ?? slides.find(s => s.kind === 'IMAGE')?.url ?? null

export interface StoryViewer {
  audience: StoryAudience | 'admin'
  exam: string | null
  locale: string | null
}

/** Whether a story's targeting takes in this person. */
export function storyFits(s: { audiences: string[], exams: string[], locales: string[] }, v: StoryViewer) {
  if (v.audience === 'admin') return true
  if (s.audiences.length && !s.audiences.includes(v.audience)) return false
  if (s.exams.length && !(v.exam && s.exams.includes(v.exam))) return false
  if (s.locales.length && !(v.locale && s.locales.includes(v.locale))) return false
  return true
}

/** Where a story stands now. */
export function storyStatus(s: { active: boolean, startsAt: string | Date | null, endsAt: string | Date | null, slides: unknown[] }, now = new Date()) {
  if (!s.active) return 'PAUSED' as const
  if (s.endsAt && new Date(s.endsAt) <= now) return 'ENDED' as const
  if (s.startsAt && new Date(s.startsAt) > now) return 'SCHEDULED' as const
  if (!s.slides.length) return 'EMPTY' as const
  return 'LIVE' as const
}

/** Whether this person has seen every slide. */
export const storySeen = (s: Pick<StoryCard, 'slides' | 'seen'>) => s.slides.every(sl => s.seen.includes(sl.id))

/** Where to open a story: its first slide not seen yet (the start when all are seen). */
export function firstUnseen(s: Pick<StoryCard, 'slides' | 'seen'>) {
  const i = s.slides.findIndex(sl => !s.seen.includes(sl.id))
  return i < 0 ? 0 : i
}

/** The row's order: stories not seen yet first, each part in the admins' order. */
export function orderStories<T extends Pick<StoryCard, 'slides' | 'seen'> & { sortOrder?: number }>(list: T[]): T[] {
  return list
    .map((s, i) => ({ s, i, seen: storySeen(s) }))
    .sort((a, b) => Number(a.seen) - Number(b.seen) || a.i - b.i)
    .map(x => x.s)
}
