export default defineEventHandler(async (event) => {
  const { user, topic } = await requireGrammarEditor(event, String(getRouterParam(event, 'id') ?? ''))
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  return updateGrammarTopic(user, topic, body)
})
