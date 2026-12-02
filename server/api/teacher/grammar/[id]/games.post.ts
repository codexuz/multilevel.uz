export default defineEventHandler(async (event) => {
  const { user, topic } = await requireGrammarEditor(event, String(getRouterParam(event, 'id') ?? ''))
  const body = (await readBody<{ title?: string }>(event)) ?? {}
  return addGrammarGame(user, topic, body)
})
