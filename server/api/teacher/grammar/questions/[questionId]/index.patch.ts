export default defineEventHandler(async (event) => {
  const { user, topic, question } = await requireGrammarQuestion(event, String(getRouterParam(event, 'questionId') ?? ''))
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  return updateGrammarQuestion(user, topic, question.id, body)
})
