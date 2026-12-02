export default defineEventHandler(async (event) => {
  const { user, topic, game } = await requireGrammarGame(event, String(getRouterParam(event, 'gameId') ?? ''))
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  return addGrammarQuestion(user, topic, game.id, body)
})
