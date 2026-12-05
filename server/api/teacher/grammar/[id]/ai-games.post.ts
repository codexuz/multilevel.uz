// The AI writes more games for a topic from its title, level and rule: { notes? }.
export default defineEventHandler(async (event) => {
  const { user, topic } = await requireGrammarEditor(event, String(getRouterParam(event, 'id')))
  const body = (await readBody<{ notes?: string }>(event)) ?? {}
  return aiGamesForTopic(user, topic, body)
})
