/** The student app's main pages that can have a video guide, keyed by the path they live at. */
export const GUIDE_PAGES = ['tests', 'results', 'words', 'discover'] as const
export type GuidePage = typeof GUIDE_PAGES[number]

export const isGuidePage = (v: unknown): v is GuidePage => typeof v === 'string' && (GUIDE_PAGES as readonly string[]).includes(v)

/** The page a path is, when it is one of the main pages itself (not a page under it). */
export function guidePageOf(path: string): GuidePage | null {
  const p = path.replace(/\/+$/, '').slice(1)
  return isGuidePage(p) ? p : null
}

export interface VideoGuide { page: GuidePage, url: string, title: string | null, updatedAt: string }

/** A guide's address as given, if it is a plain http(s) address of sensible length; else null. */
export function cleanGuideUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s || s.length > 2000) return null
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}
