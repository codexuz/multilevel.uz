export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  const slug = String(getRouterParam(event, 'slug') ?? '')
  const body = await readBody<{ gameId?: string | null, answers?: Record<string, unknown> }>(event)
  return finishGrammarRound(slug, body ?? {}, viewer)
})
