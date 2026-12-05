export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const q = getQuery(event)
  const deckId = typeof q.deckId === 'string' ? q.deckId : undefined
  const grammarTopicId = typeof q.grammarTopicId === 'string' ? q.grammarTopicId : undefined
  const games = await listVocabLiveHistory(user, deckId, grammarTopicId)
  return { games }
})
