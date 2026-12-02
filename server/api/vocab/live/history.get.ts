export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const q = getQuery(event)
  const deckId = typeof q.deckId === 'string' ? q.deckId : undefined
  const games = await listVocabLiveHistory(user, deckId)
  return { games }
})
