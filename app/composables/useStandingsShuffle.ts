/**
 * The standings between questions, Kahoot-style: they first appear in the order they had before the
 * question, with the old scores, then the scores roll up and the rows slide to their new places
 * (pair with <TransitionGroup> for the slide). The old scores are remembered from `rows` while the
 * settled standings are on screen and whenever `snapshotWhen` turns true (e.g. a question starts), so
 * whoever drives the screen does not need to know them.
 */
export interface StandingRow { id: string, score: number }

export function useStandingsShuffle<T extends StandingRow>(opts: {
  rows: () => T[]
  /** True while the standings are on screen. */
  active: () => boolean
  /** Remember the scores when this turns true. */
  snapshotWhen?: () => boolean
  limit: number
  /** How long the old order stays before the shuffle. */
  holdMs?: number
  onShuffle?: (moved: boolean) => void
}) {
  const before = ref(new Map<string, number>())
  const stage = ref<'before' | 'after'>('after')
  /** The scores the settled rows roll up from. */
  const rolledFrom = ref(new Map<string, number>())
  let timer: ReturnType<typeof setTimeout> | null = null

  function remember() {
    const rows = opts.rows()
    if (rows.length) before.value = new Map(rows.map(r => [r.id, r.score]))
  }
  if (opts.snapshotWhen) watch(opts.snapshotWhen, (on, was) => { if (on && !was) remember() })

  function order(useOld: boolean) {
    const rows = opts.rows()
    if (!useOld) return rows.slice(0, opts.limit).map(r => ({ row: r, score: r.score, from: rolledFrom.value.get(r.id) ?? r.score }))
    return rows
      .filter(r => before.value.has(r.id))
      .map(r => ({ row: r, score: before.value.get(r.id)!, from: before.value.get(r.id)! }))
      .sort((a, b) => b.score - a.score)
      .slice(0, opts.limit)
  }

  // Once the standings have shuffled they are the truth: keep remembering them while on screen, as
  // the next state may not carry them.
  let live = false
  watch(opts.rows, () => { if (live) remember() })
  function settle() {
    rolledFrom.value = before.value
    stage.value = 'after'
    live = true
    remember()
  }

  watch(opts.active, (on, was) => {
    if (timer) clearTimeout(timer)
    if (!on) {
      live = false
      stage.value = 'after'
      return
    }
    if (was || !before.value.size || prefersReducedMotion()) {
      settle()
      return
    }
    stage.value = 'before'
    timer = setTimeout(() => {
      const old = order(true).map(x => x.row.id).join()
      const moved = old !== order(false).map(x => x.row.id).join()
      settle()
      opts.onShuffle?.(moved)
    }, opts.holdMs ?? 1300)
  }, { immediate: true })
  onBeforeUnmount(() => { if (timer) clearTimeout(timer) })

  /** The rows to draw now: `score` is what to show, `from` where its counter starts. */
  const shown = computed(() => order(stage.value === 'before'))
  return { stage, shown, before }
}
