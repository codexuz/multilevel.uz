/**
 * Live Speaking's clock: once a minute it closes rooms whose time is up (or that nobody joined),
 * takes out of rooms students whose page is gone, and ends Quick Match proposals nobody answered.
 * Room and turn ends are also timed in memory (speaking-arena.ts); this catches what a restart lost.
 */
export default defineNitroPlugin((nitro) => {
  if (process.env.SPEAKING_SWEEP === 'false' || import.meta.prerender) return
  const run = async () => {
    try {
      await sweepRooms()
      await expireMatches()
    } catch (e) {
      console.error('[speaking] sweep failed:', e)
    }
  }
  const first = setTimeout(run, 15_000)
  const timer = setInterval(run, 60_000)
  nitro.hooks.hook('close', () => {
    clearTimeout(first)
    clearInterval(timer)
  })
})
