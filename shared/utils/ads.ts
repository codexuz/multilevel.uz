/**
 * Ads: cards from sponsors (labelled "Ad") or Mockmee's own promotions, shown in a few places of the
 * app to the people they target. Never on exam screens, reviews, sign-in or onboarding: only the
 * places below have a slot.
 */

export interface AdPlacementDef {
  key: string
  label: string
  /** Where it is, for the admins. */
  where: string
  /** Who opens that page. */
  audience: 'student' | 'teacher' | 'guest' | 'mixed'
}

export const AD_PLACEMENTS: AdPlacementDef[] = [
  { key: 'dashboard', label: 'Student dashboard', where: '/dashboard, under the summary', audience: 'student' },
  { key: 'tests', label: 'Test catalogue', where: '/tests, above the tests', audience: 'mixed' },
  { key: 'result', label: 'Result page', where: 'After a test\'s score', audience: 'student' },
  { key: 'discover', label: 'Discover', where: '/discover, under the header', audience: 'mixed' },
  { key: 'answers', label: 'Answer pages', where: '/listening, /reading, /writing answers (often visitors from search)', audience: 'guest' },
  { key: 'teacher', label: 'Teacher dashboard', where: '/teacher, under the summary', audience: 'teacher' }
]
export const AD_PLACEMENT_KEYS = AD_PLACEMENTS.map(p => p.key)
export const isAdPlacement = (v: unknown): v is string => typeof v === 'string' && AD_PLACEMENT_KEYS.includes(v)

export const AD_AUDIENCES = [
  { key: 'student', label: 'Students' },
  { key: 'teacher', label: 'Teachers' },
  { key: 'guest', label: 'Visitors not signed in' }
] as const
export const AD_EXAMS = ['MULTILEVEL', 'IELTS'] as const
export const AD_LOCALES = [{ key: 'uz', label: 'O‘zbekcha' }, { key: 'ru', label: 'Русский' }, { key: 'en', label: 'English' }] as const
export const AD_BUYERS = [
  { key: 'ALL', label: 'Everyone' },
  { key: 'FREE', label: 'Only people who have not bought anything' },
  { key: 'PAYING', label: 'Only people who have bought something' }
] as const

export type AdKind = 'SPONSOR' | 'HOUSE'
export type AdAudience = typeof AD_AUDIENCES[number]['key']
export type AdBuyers = typeof AD_BUYERS[number]['key']

/** An ad as a slot shows it. */
export interface AdCard {
  id: string
  kind: AdKind
  title: string
  body: string | null
  imageUrl: string | null
  linkUrl: string
  ctaLabel: string | null
  /** Opens in a new tab: a link off the site. */
  external: boolean
}

/** An ad as the admins see it, with how it did. */
export interface AdminAd extends AdCard {
  advertiser: string | null
  placements: string[]
  audiences: AdAudience[]
  exams: string[]
  locales: string[]
  buyers: AdBuyers
  startsAt: string | null
  endsAt: string | null
  active: boolean
  priority: number
  dailyCap: number
  createdAt: string
  views: number
  clicks: number
  reach: number
}

export const AD_TITLE_MAX = 80
export const AD_BODY_MAX = 180
export const AD_CTA_MAX = 24

/** A link an ad may lead to: https (or http) off the site, or a page of the site. */
export function cleanAdLink(raw: unknown): string | null {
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
export const isExternalAdLink = (link: string) => !link.startsWith('/')

/** What an admin may set on an ad, checked and trimmed; `partial` leaves out what was not sent. */
export function cleanAdInput(body: Record<string, unknown>, partial = false) {
  const errors: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in body
  const text = (k: string, max: number) => {
    const v = typeof body[k] === 'string' ? (body[k] as string).trim().slice(0, max) : ''
    return v || null
  }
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

  if (has('kind')) out.kind = body.kind === 'HOUSE' ? 'HOUSE' : 'SPONSOR'
  if (has('advertiser')) out.advertiser = text('advertiser', 80)
  if (has('title')) {
    out.title = text('title', AD_TITLE_MAX)
    if (!out.title) errors.push('Write a heading')
  }
  if (has('body')) out.body = text('body', AD_BODY_MAX)
  if (has('imageUrl')) {
    const img = body.imageUrl ? cleanAdLink(body.imageUrl) : null
    if (body.imageUrl && (!img || img.startsWith('/'))) errors.push('The picture must be a full https link')
    out.imageUrl = img
  }
  if (has('linkUrl')) {
    out.linkUrl = cleanAdLink(body.linkUrl)
    if (!out.linkUrl) errors.push('Give a link: https://… or a page of the site like /packs/…')
  }
  if (has('ctaLabel')) out.ctaLabel = text('ctaLabel', AD_CTA_MAX)
  if (has('placements')) out.placements = list('placements', AD_PLACEMENT_KEYS)
  if (has('audiences')) out.audiences = list('audiences', AD_AUDIENCES.map(a => a.key))
  if (has('exams')) out.exams = list('exams', AD_EXAMS)
  if (has('locales')) out.locales = list('locales', AD_LOCALES.map(l => l.key))
  if (has('buyers')) out.buyers = AD_BUYERS.some(b => b.key === body.buyers) ? body.buyers : 'ALL'
  if (has('startsAt')) out.startsAt = when('startsAt')
  if (has('endsAt')) out.endsAt = when('endsAt')
  if (out.startsAt && out.endsAt && (out.endsAt as Date) <= (out.startsAt as Date)) errors.push('The end must come after the start')
  if (has('active')) out.active = body.active !== false
  if (has('priority')) out.priority = Math.max(0, Math.min(10, Math.round(Number(body.priority) || 0)))
  if (has('dailyCap')) out.dailyCap = Math.max(0, Math.min(50, Math.round(Number(body.dailyCap ?? 3) || 0)))
  return { values: out, errors }
}

/** Where an ad stands now: running, waiting for its start, ended or turned off. */
export function adStatus(ad: { active: boolean, startsAt: string | Date | null, endsAt: string | Date | null, placements: string[] }, now = new Date()) {
  if (!ad.active) return 'PAUSED' as const
  if (ad.endsAt && new Date(ad.endsAt) <= now) return 'ENDED' as const
  if (ad.startsAt && new Date(ad.startsAt) > now) return 'SCHEDULED' as const
  if (!ad.placements.length) return 'NOWHERE' as const
  return 'RUNNING' as const
}

/** Who sees a slot: the part of the app, exam, language and whether they bought anything. */
export interface AdViewer {
  audience: AdAudience | 'admin'
  exam: string | null
  locale: string | null
  paying: boolean
}

/** Whether an ad's targeting takes in this viewer (admins see every ad, to check them). */
export function adFits(ad: { audiences: string[], exams: string[], locales: string[], buyers: string }, v: AdViewer) {
  if (v.audience === 'admin') return true
  if (ad.audiences.length && !ad.audiences.includes(v.audience)) return false
  if (ad.exams.length && !(v.exam && ad.exams.includes(v.exam))) return false
  if (ad.locales.length && !(v.locale && ad.locales.includes(v.locale))) return false
  if (ad.buyers === 'FREE' && v.paying) return false
  if (ad.buyers === 'PAYING' && !v.paying) return false
  return true
}

/** An ad's daily numbers as CSV: day, place, views, clicks, click rate; a total line at the end. */
export function adReportCsv(title: string, rows: { day: string, placement: string, views: number, clicks: number }[]) {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const rate = (c: number, v: number) => (v ? `${((c / v) * 100).toFixed(2)}%` : '')
  const place = (k: string) => AD_PLACEMENTS.find(p => p.key === k)?.label ?? k
  const lines = [['Ad', 'Day', 'Place', 'Views', 'Clicks', 'Click rate'].join(',')]
  for (const r of rows) lines.push([cell(title), r.day, cell(place(r.placement)), r.views, r.clicks, rate(r.clicks, r.views)].join(','))
  const v = rows.reduce((n, r) => n + r.views, 0)
  const c = rows.reduce((n, r) => n + r.clicks, 0)
  lines.push([cell(title), 'Total', '', v, c, rate(c, v)].join(','))
  return `${lines.join('\n')}\n`
}
