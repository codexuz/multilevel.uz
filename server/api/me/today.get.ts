// The dashboard's "Today": the exam ahead, today's study plan (shared/utils/daily-plan.ts), today's
// speaking minutes, mistakes waiting and my place on this week's board. Each part stands alone: one
// that fails is left out rather than failing the page.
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
  const tk = ok(talk)
  const talkNow = tk && talkEnabled() ? { used: tk.used, left: tk.left, limit: tk.limit, topic: tk.topic } : null
  const n = ok(notebook)
  const mistakes = n ? mistakeCounts(n).OPEN : null
  const day = p ? await todayPlanOf(user, p, { talk: talkNow, mistakes: mistakes ?? 0 }).catch(() => null) : null
  const board = ok(top)
  const sections = p?.goals.filter(g => g.kind === 'SECTION') ?? []
  return {
    exam: p ? { exam: p.exam, daysLeft: p.daysLeft, target: p.targetScore, level: p.currentLevel } : null,
    plan: day && { ...day, week: { done: sections.filter(g => g.done).length, of: sections.length } },
    talk: talkNow,
    mistakes,
    board: ok(place) && board
      ? { ...ok(place)!, top: board.slice(0, 3).map(r => ({ name: r.name, avatarUrl: r.avatarUrl, xp: r.xp, me: r.id === user.id })) }
      : null
  }
})
