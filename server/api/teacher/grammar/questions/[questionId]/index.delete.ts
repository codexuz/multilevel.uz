export default defineEventHandler(async (event) => {
  const { user, topic, question } = await requireGrammarQuestion(event, String(getRouterParam(event, 'questionId') ?? ''))
  await deleteGrammarQuestion(user, topic, question.id)
  return { ok: true }
})
