export default defineEventHandler(async (event) => {
  const { user, topic, game } = await requireGrammarGame(event, String(getRouterParam(event, 'gameId') ?? ''))
  await deleteGrammarGame(user, topic, game.id)
  return { ok: true }
})
