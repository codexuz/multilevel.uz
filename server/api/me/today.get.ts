// The dashboard's "Today": the exam ahead, the next whole section to sit, today's speaking minutes,
// mistakes waiting for a retry and my place on this week's board. Each part stands alone: one that
// fails is left out rather than failing the page.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const [plan, talk, notebook, place, top] = await Promise.allSettled([
    planOf(user),
    talkToday(user.id),
    notebookOf(user.id),
    myPlace(user.id, 'week'),
    topOfBoard('week')
  ])
  const ok = <T>(r: PromiseSettledResult<T>) => (r.status === 'fulfilled' ? r.value : null)
  const p = ok(plan)
  const sections = p?.goals.filter(g => g.kind === 'SECTION') ?? []
  const next = sections.find(g => !g.done) ?? null
  const t = ok(talk)
  const n = ok(notebook)
  const board = ok(top)
  return {
    exam: p ? { exam: p.exam, daysLeft: p.daysLeft, target: p.targetScore, week: p.week } : null,
    section: p && sections.length
      ? { next: next && { skill: next.skill, score: next.score ?? null, target: next.target ?? null, to: next.to }, done: sections.filter(g => g.done).length, of: sections.length }
      : null,
    talk: t && talkEnabled() ? { used: t.used, left: t.left, limit: t.limit, topic: t.topic } : null,
    mistakes: n ? mistakeCounts(n).OPEN : null,
    board: ok(place) && board
      ? { ...ok(place)!, top: board.slice(0, 3).map(r => ({ name: r.name, avatarUrl: r.avatarUrl, xp: r.xp, me: r.id === user.id })) }
      : null
  }
})
