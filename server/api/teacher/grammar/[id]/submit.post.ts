export default defineEventHandler(async (event) => {
  const { user, topic } = await requireGrammarEditor(event, String(getRouterParam(event, 'id') ?? ''))
  return submitGrammarTopic(user, topic)
})
