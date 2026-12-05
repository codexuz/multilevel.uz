/**
 * Visual canvas themes for the Kahoot-style Creator Studio, Solo Quiz, Flashcards, and Live Arena.
 * Each theme provides rich layered CSS backgrounds with guaranteed foreground contrast.
 */

export const KAHOOT_THEME_IDS = ['standard', 'spring', 'summer', 'autumn', 'winter', 'midnight'] as const
export type KahootThemeId = (typeof KAHOOT_THEME_IDS)[number]

export interface KahootTheme {
  id: KahootThemeId
  label: string
  /** CSS background string applied to the full studio/arena canvas. */
  canvasStyle: string
  /** Small preview swatch background for the Themes sidebar. */
  swatchStyle: string
  /** Footer strip accent color on theme selector thumbnails. */
  barColor: string
  /** Whether the background is dark (true -> white overlay chrome, false -> dark overlay chrome). */
  dark: boolean
}

export const KAHOOT_THEMES: readonly KahootTheme[] = [
  {
    id: 'standard',
    label: 'Standard',
    canvasStyle: 'radial-gradient(circle at 18% 20%, rgba(168,85,247,0.45), transparent 52%), radial-gradient(circle at 82% 78%, rgba(59,130,246,0.35), transparent 50%), linear-gradient(135deg, #3b1c7a 0%, #4c1d95 52%, #2e1065 100%)',
    swatchStyle: 'linear-gradient(135deg, #5b21b6 0%, #3b0764 100%)',
    barColor: '#4c1d95',
    dark: true
  },
  {
    id: 'spring',
    label: 'Spring',
    canvasStyle: 'radial-gradient(circle at 20% 25%, rgba(251,191,36,0.35), transparent 48%), radial-gradient(circle at 80% 75%, rgba(52,211,153,0.4), transparent 50%), linear-gradient(135deg, #065f46 0%, #047857 50%, #0f766e 100%)',
    swatchStyle: 'linear-gradient(135deg, #10b981 0%, #0f766e 100%)',
    barColor: '#e11d48',
    dark: true
  },
  {
    id: 'summer',
    label: 'Summer',
    canvasStyle: 'radial-gradient(circle at 75% 18%, rgba(251,191,36,0.45), transparent 45%), radial-gradient(circle at 20% 80%, rgba(14,165,233,0.45), transparent 52%), linear-gradient(135deg, #0369a1 0%, #0284c7 52%, #0e7490 100%)',
    swatchStyle: 'linear-gradient(135deg, #0ea5e9 0%, #0369a1 100%)',
    barColor: '#0f766e',
    dark: true
  },
  {
    id: 'autumn',
    label: 'Autumn',
    canvasStyle: 'radial-gradient(circle at 22% 24%, rgba(251,146,60,0.45), transparent 50%), radial-gradient(circle at 82% 76%, rgba(225,29,72,0.35), transparent 48%), linear-gradient(135deg, #9a3412 0%, #c2410c 50%, #7c2d12 100%)',
    swatchStyle: 'linear-gradient(135deg, #f97316 0%, #9a3412 100%)',
    barColor: '#d97706',
    dark: true
  },
  {
    id: 'winter',
    label: 'Winter',
    canvasStyle: 'radial-gradient(circle at 25% 20%, rgba(125,211,252,0.35), transparent 50%), radial-gradient(circle at 80% 80%, rgba(147,197,253,0.28), transparent 50%), linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 48%, #0f172a 100%)',
    swatchStyle: 'linear-gradient(135deg, #60a5fa 0%, #1e3a8a 100%)',
    barColor: '#1d4ed8',
    dark: true
  },
  {
    id: 'midnight',
    label: 'Midnight',
    canvasStyle: 'radial-gradient(circle at 20% 25%, rgba(99,102,241,0.3), transparent 48%), radial-gradient(circle at 80% 75%, rgba(236,72,153,0.25), transparent 48%), linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #090d1f 100%)',
    swatchStyle: 'linear-gradient(135deg, #1e1b4b 0%, #090d1f 100%)',
    barColor: '#111827',
    dark: true
  }
] as const

export function getKahootTheme(id?: string | null): KahootTheme {
  return KAHOOT_THEMES.find(t => t.id === id) ?? KAHOOT_THEMES[0]!
}

export function normalizeKahootTheme(id?: unknown): KahootThemeId {
  return KAHOOT_THEME_IDS.includes(id as KahootThemeId) ? (id as KahootThemeId) : 'standard'
}

/**
 * The canvas behind a deck's or topic's slides: its picture (dimmed so white cards stay readable) when
 * it has one, else its theme. Only http(s) and site-relative URLs are used.
 */
export function canvasBackground(themeId?: string | null, backgroundUrl?: string | null): string {
  const url = safeImageUrl(backgroundUrl)
  return url
    ? `linear-gradient(rgba(15,23,42,0.42), rgba(15,23,42,0.42)), url("${url.replace(/["\\\n\r]/g, encodeURIComponent)}") center / cover no-repeat`
    : getKahootTheme(themeId).canvasStyle
}

/** A picture URL that may be shown: http(s) or a path on this site; anything else is dropped. */
export function safeImageUrl(url?: unknown): string | null {
  const u = String(url ?? '').trim().slice(0, 1000)
  return u && (/^https?:\/\//i.test(u) || (u.startsWith('/') && !u.startsWith('//'))) ? u : null
}
