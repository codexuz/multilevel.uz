// Deck vocabulary stats as a UTF-8 CSV spreadsheet (?view=students|words|matrix&groupId=).
export default defineEventHandler(async (event) => {
  const { deck } = await requireDeckTeacher(event, String(getRouterParam(event, 'id')))
  const q = getQuery(event)
  const view = q.view === 'words' || q.view === 'matrix' ? q.view : 'students'
  const groupId = typeof q.groupId === 'string' && q.groupId ? q.groupId : null
  const safeTitle = (deck.title || 'deck').replace(/[^\w-]+/g, '_').slice(0, 40)
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="deck-${safeTitle}-${view}-${new Date().toISOString().slice(0, 10)}.csv"`)
  return `\uFEFF${await deckStatsCsv(deck, view, groupId)}`
})
