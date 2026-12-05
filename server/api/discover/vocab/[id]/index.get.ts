export default defineEventHandler(async (event) => {
  const viewer = await requireUser(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  return publicVocabDeckDetail(id, viewer)
})
