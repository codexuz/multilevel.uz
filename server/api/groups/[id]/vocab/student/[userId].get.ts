// Per-word mastery and round attempt history for a student in this class (all decks or ?deckId=).
export default defineEventHandler(async (event) => {
  const groupId = String(getRouterParam(event, 'id'))
  const userId = String(getRouterParam(event, 'userId'))
  await requireClassTeacher(event, groupId)
  const q = getQuery(event)
  const deckId = typeof q.deckId === 'string' && q.deckId ? q.deckId : null
  return await studentGroupVocabDrilldown(groupId, userId, deckId)
})
