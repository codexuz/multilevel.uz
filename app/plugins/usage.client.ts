/**
 * Counts the time a signed-in student or teacher spends on each page, for the admins' Usage report.
 * A page counts while the tab is visible and in use: touched (a click, a key, a scroll) in the last
 * few minutes, or playing a recording or video. On exam screens, where one reads or listens for a
 * long time without touching anything, the pause allowed is longer. Totals go to the server every
 * minute and when the tab is hidden or closed. Admins are not counted.
 */
const TICK_S = 5
const FLUSH_EVERY = 12 // ticks: a minute
const IDLE_MS = 3 * 60_000
const EXAM_IDLE_MS = 15 * 60_000

export default defineNuxtPlugin(() => {
  const { me } = useMe()
  const router = useRouter()
  const tracking = () => !!me.value && me.value.role !== 'admin'

  const pending = new Map<string, { s: number, v: number }>()
  let path = ''
  /** The address last counted as opened, so one opening is not counted twice. */
  let opened = ''
  let lastInput = Date.now()
  let ticks = 0

  const add = (p: string, s: number, v: number) => {
    const e = pending.get(p) ?? { s: 0, v: 0 }
    e.s += s
    e.v += v
    pending.set(p, e)
  }
  function enter() {
    const r = router.currentRoute.value
    const pattern = r.matched.at(-1)?.path
    path = pattern ? usagePathOf(pattern, r.params as Record<string, string>) : ''
    if (!path || !tracking() || r.path === opened) return
    opened = r.path
    add(path, 0, 1)
  }
  const playing = () => [...document.querySelectorAll<HTMLMediaElement>('audio, video')].some(m => !m.paused && !m.ended)
  const examScreen = () => /^\/tests\/\[slug\]\/(LISTENING|READING|WRITING|SPEAKING)$/.test(path)

  function flush(leaving = false) {
    if (!pending.size || !tracking()) return
    const items = [...pending].map(([p, e]) => ({ p, s: e.s, v: e.v }))
    pending.clear()
    const body = JSON.stringify({ items })
    if (leaving && navigator.sendBeacon) {
      navigator.sendBeacon('/api/me/usage', new Blob([body], { type: 'application/json' }))
      return
    }
    $fetch('/api/me/usage', { method: 'POST', body: { items }, keepalive: true }).catch(() => {})
  }

  for (const ev of ['pointerdown', 'keydown', 'scroll', 'wheel', 'touchstart'] as const) {
    window.addEventListener(ev, () => (lastInput = Date.now()), { passive: true, capture: true })
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush(true)
    else lastInput = Date.now()
  })
  window.addEventListener('pagehide', () => flush(true))

  setInterval(() => {
    if (!path || !tracking() || document.visibilityState !== 'visible') return
    const idle = Date.now() - lastInput
    if (idle < (examScreen() ? EXAM_IDLE_MS : IDLE_MS) || playing()) add(path, TICK_S, 0)
    if (++ticks % FLUSH_EVERY === 0) flush()
  }, TICK_S * 1000)

  router.afterEach(() => enter())
  // The page it opened on, once the user is known.
  watch(() => me.value?.id, (id, before) => {
    if (id && !before) enter()
  }, { immediate: true })
})
