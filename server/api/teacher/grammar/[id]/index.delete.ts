export default defineEventHandler(async (event) => {
  const { topic } = await requireGrammarEditor(event, String(getRouterParam(event, 'id') ?? ''))
  await deleteGrammarTopic(topic)
  return { ok: true }
})
