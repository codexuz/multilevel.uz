/**
 * Time spent in the app: each page is counted by its route's pattern (/tests/[slug]/READING, not each
 * test's own address), and pages are grouped into features (Reading, Words, Live Speaking…) for the
 * admins' Usage report.
 */

const EXAM_SKILLS = ['LISTENING', 'READING', 'WRITING', 'SPEAKING']

/**
 * A route's pattern as a page name: "/tests/:slug()/:skill()" → "/tests/[slug]/READING". The skill
 * keeps its value (it says which exam screen); every other parameter becomes [name].
 */
export function usagePathOf(pattern: string, params: Record<string, string | string[] | undefined> = {}): string {
  const path = pattern
    .replace(/\/:([A-Za-z_]\w*)\(\.\*\)\*?/g, '/[...$1]')
    .replace(/\/:([A-Za-z_]\w*)(\(\))?\??/g, (_, name: string) => {
      if (name === 'skill') {
        const v = String(params.skill ?? '').toUpperCase()
        if (EXAM_SKILLS.includes(v)) return `/${v}`
      }
      return `/[${name}]`
    })
  const clean = path.replace(/\/+$/, '') || '/'
  return clean.slice(0, 120)
}

/** What a page name may look like, checked on the server. */
export const USAGE_PATH_RE = /^\/[\w\-/[\].]{0,119}$/

export interface UsageFeature {
  key: string
  label: string
  icon: string
  /** Which part uses it most, for the report's grouping. */
  area: 'student' | 'teacher' | 'both'
}

const f = (key: string, label: string, icon: string, area: UsageFeature['area'], ...match: RegExp[]) => ({ key, label, icon, area, match })

// The first that matches wins, so the narrower come first.
const RULES = [
  f('listening', 'Listening test', 'i-lucide-headphones', 'student', /^\/tests\/\[slug\]\/LISTENING$/),
  f('reading', 'Reading test', 'i-lucide-book-open', 'student', /^\/tests\/\[slug\]\/READING$/),
  f('writing', 'Writing test', 'i-lucide-pen-line', 'student', /^\/tests\/\[slug\]\/WRITING$/),
  f('speaking', 'Speaking test', 'i-lucide-mic', 'student', /^\/tests\/\[slug\]\/SPEAKING$/),
  f('results', 'Results & review', 'i-lucide-chart-column', 'student', /^\/results/, /^\/tests\/\[slug\]\/[^/]+\/(result|review)$/, /^\/(feedback|speaking-result|share|report)\//),
  f('catalogue', 'Test catalogue', 'i-lucide-clipboard-list', 'both', /^\/tests(\/\[slug\])?$/, /^\/packs\//),
  f('dashboard', 'Dashboard', 'i-lucide-layout-dashboard', 'both', /^\/dashboard$/, /^\/teacher$/),
  f('words', 'My Words', 'i-lucide-book-open-text', 'student', /^\/words/),
  f('dictation', 'Dictation', 'i-lucide-keyboard', 'both', /^\/discover\/dictation\//, /^\/teacher\/dictation\//),
  f('grammar', 'Grammar', 'i-lucide-spell-check', 'both', /^\/grammar/, /^\/teacher\/grammar/),
  f('live-games', 'Live games', 'i-lucide-gamepad-2', 'both', /^\/play/, /^\/teacher\/vocabulary\/live\//),
  f('vocab-decks', 'Vocabulary decks', 'i-lucide-layers', 'both', /^\/discover\/vocab\//, /^\/teacher\/vocabulary/),
  f('discover', 'Discover', 'i-lucide-sparkles', 'both', /^\/discover/),
  f('live-mock', 'Live mock', 'i-lucide-trophy', 'student', /^\/live$/),
  f('live-speaking', 'Live Speaking', 'i-lucide-audio-lines', 'student', /^\/speaking/),
  f('courses', 'Courses', 'i-lucide-graduation-cap', 'both', /^\/courses/, /^\/teacher\/courses/),
  f('homework', 'Homework & tasks', 'i-lucide-clipboard-pen-line', 'both', /^\/work\//, /^\/teacher\/tasks/),
  f('classes', 'Classes & groups', 'i-lucide-users', 'both', /^\/(groups|classes|join)(\/|$)/, /^\/teach$/),
  f('online', 'Online classes', 'i-lucide-video', 'both', /^\/online$/, /^\/teacher\/classes$/),
  f('builder', 'Test builder', 'i-lucide-hammer', 'teacher', /^\/builder/),
  f('marking', 'Marking', 'i-lucide-check-check', 'teacher', /^\/marking/),
  f('mocks', 'Mock sessions', 'i-lucide-calendar-clock', 'teacher', /^\/mocks/, /^\/seat$/, /^\/teacher\/speaking-mock/),
  f('students', 'Students & results', 'i-lucide-user-round-search', 'teacher', /^\/teacher\/(results|students)$/),
  f('library', 'Library', 'i-lucide-library-big', 'teacher', /^\/teacher\/(library|resources)/),
  f('earn', 'Credits & packs', 'i-lucide-gift', 'student', /^\/(earn|billing)/),
  f('answers', 'Answer pages', 'i-lucide-file-text', 'both', /^\/(listening|reading|writing)(\/|$)/),
  f('account', 'Profile & settings', 'i-lucide-user-cog', 'both', /^\/(profile|settings|onboarding|support|account|login)(\/|$)/),
  f('home', 'Home page', 'i-lucide-house', 'both', /^\/$/)
]

export const USAGE_FEATURES: UsageFeature[] = [
  ...RULES.map(({ match: _, ...r }) => r),
  { key: 'other', label: 'Other pages', icon: 'i-lucide-ellipsis', area: 'both' }
]

/** The feature a page belongs to. */
export function usageFeatureOf(path: string): string {
  return RULES.find(r => r.match.some(m => m.test(path)))?.key ?? 'other'
}

export const usageFeature = (key: string) => USAGE_FEATURES.find(x => x.key === key) ?? USAGE_FEATURES.at(-1)!
