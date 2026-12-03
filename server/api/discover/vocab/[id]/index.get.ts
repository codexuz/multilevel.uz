export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  return publicVocabDeckDetail(id, viewer)
})
