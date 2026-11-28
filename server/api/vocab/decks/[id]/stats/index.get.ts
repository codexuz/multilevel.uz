// Full deck analytics for its teacher: students, per-word difficulty, and student × word mastery matrix.
export default defineEventHandler(async (event) => {
  const { deck } = await requireDeckTeacher(event, String(getRouterParam(event, 'id')))
  const q = getQuery(event)
  const groupId = typeof q.groupId === 'string' && q.groupId ? q.groupId : null
  return await deckAnalytics(deck, groupId)
})
