// Per-word mastery and round attempt history for a single student inside a deck.
export default defineEventHandler(async (event) => {
  const { deck } = await requireDeckTeacher(event, String(getRouterParam(event, 'id')))
  const userId = String(getRouterParam(event, 'userId'))
  return await studentDeckDrilldown(userId, deck)
})
