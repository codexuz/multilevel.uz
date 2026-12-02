export default defineEventHandler(async (event) => {
  const { user, topic, game } = await requireGrammarGame(event, String(getRouterParam(event, 'gameId') ?? ''))
  const body = (await readBody<{ title?: string, position?: number }>(event)) ?? {}
  await updateGrammarGame(user, topic, game.id, body)
  return { ok: true }
})
