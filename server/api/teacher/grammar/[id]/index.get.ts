export default defineEventHandler(async (event) => {
  const { topic } = await requireGrammarEditor(event, String(getRouterParam(event, 'id') ?? ''))
  return editorTopic(topic.id)
})
