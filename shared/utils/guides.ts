/**
 * Video guides: short how-to videos an admin puts on pages of the student app and of the Teacher
 * panel. A page is named by its part and path ("student:/tests", "teacher:/builder"), so a page both
 * parts open (the test catalogue, Discover) can have a guide for students and another for teachers.
 */
export type GuideArea = 'student' | 'teacher'

export interface GuidePageDef {
  key: string
  area: GuideArea
  path: string
  /** Its name in the menu, as an i18n key. */
  label: string
  icon: string
}

const page = (area: GuideArea, path: string, label: string, icon: string): GuidePageDef => ({ key: `${area}:${path}`, area, path, label, icon })

/** The pages a guide can be shown on: each part's own menu, in its order. */
export const GUIDE_PAGES: GuidePageDef[] = [
  page('student', '/dashboard', 'nav.dashboard', 'i-lucide-layout-dashboard'),
  page('student', '/tests', 'nav.tests', 'i-lucide-clipboard-list'),
  page('student', '/speaking', 'arena.nav', 'i-lucide-audio-lines'),
  page('student', '/courses', 'nav.courses', 'i-lucide-graduation-cap'),
  page('student', '/discover', 'discover.nav', 'i-lucide-sparkles'),
  page('student', '/groups', 'nav.groups', 'i-lucide-users'),
  page('student', '/results', 'nav.results', 'i-lucide-chart-column'),
  page('student', '/leaderboard', 'board.nav', 'i-lucide-trophy'),
  page('student', '/words', 'nav.words', 'i-lucide-book-open-text'),
  page('student', '/online', 'nav.online', 'i-lucide-video'),
  page('student', '/earn', 'nav.earn', 'i-lucide-gift'),
  page('teacher', '/teacher', 'panel.dashboard', 'i-lucide-layout-dashboard'),
  page('teacher', '/discover', 'discover.nav', 'i-lucide-compass'),
  page('teacher', '/classes', 'panel.myClasses', 'i-lucide-users'),
  page('teacher', '/teacher/classes', 'nav.online', 'i-lucide-video'),
  page('teacher', '/teacher/courses', 'nav.courses', 'i-lucide-graduation-cap'),
  page('teacher', '/teacher/library', 'authoring.library', 'i-lucide-library-big'),
  page('teacher', '/teacher/tasks', 'tasks.nav', 'i-lucide-clipboard-pen-line'),
  page('teacher', '/builder', 'panel.myTests', 'i-lucide-file-pen-line'),
  page('teacher', '/tests', 'panel.testLibrary', 'i-lucide-clipboard-list'),
  page('teacher', '/mocks', 'panel.mockSessions', 'i-lucide-calendar-clock'),
  page('teacher', '/teacher/speaking-mock', 'speakingMock.nav', 'i-lucide-mic'),
  page('teacher', '/marking', 'panel.marking', 'i-lucide-pen-line'),
  page('teacher', '/teacher/results', 'panel.results', 'i-lucide-chart-column'),
  page('teacher', '/teacher/students', 'panel.students', 'i-lucide-user-round'),
  page('teacher', '/teacher/resources', 'panel.resources', 'i-lucide-folder-open')
]

const BY_KEY = new Map(GUIDE_PAGES.map(p => [p.key, p]))
export const guidePage = (key: string) => BY_KEY.get(key) ?? null
export const isGuidePageKey = (v: unknown): v is string => typeof v === 'string' && BY_KEY.has(v)

/** The page key a visit is on: the viewer's part and the path, when that is one of GUIDE_PAGES itself (not a page under it). */
export function guidePageKeyOf(area: GuideArea, path: string): string | null {
  const key = `${area}:${path.replace(/\/+$/, '') || '/'}`
  return BY_KEY.has(key) ? key : null
}

export interface VideoGuide {
  id: string
  title: string | null
  url: string
  /** GUIDE_PAGES keys. */
  pages: string[]
  position: number
  updatedAt: string
}

export const GUIDE_TITLE_MAX = 120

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

/** The pages asked for, known ones only, each once, in GUIDE_PAGES order. */
export function cleanGuidePages(raw: unknown): string[] {
  const asked = new Set(Array.isArray(raw) ? raw.filter(isGuidePageKey) : [])
  return GUIDE_PAGES.filter(p => asked.has(p.key)).map(p => p.key)
}
