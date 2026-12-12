// The XP leaderboard for everyone: ?period=week|all → { period, top, me }.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const period: BoardPeriod = getQuery(event).period === 'all' ? 'all' : 'week'
  const [top, me] = await Promise.all([topOfBoard(period), myPlace(user.id, period)])
  return { period, top: top.map(r => ({ name: r.name, avatarUrl: r.avatarUrl, xp: r.xp, move: r.move, me: r.id === user.id })), me }
})
