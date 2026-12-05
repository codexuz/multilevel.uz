// A finished solo game: { correct, total, answers?: [{ cardId, correct }] }.
export default defineEventHandler(async (event) => {
  const viewer = await requireUser(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const body = (await readBody<{ correct?: number, total?: number, answers?: unknown }>(event)) ?? {}
  return recordPublicVocabPlay(id, body, viewer)
})
