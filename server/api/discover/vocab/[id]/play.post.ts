export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const body = (await readBody<{ correct?: number, total?: number }>(event)) ?? {}
  return recordPublicVocabPlay(id, body, viewer)
})
