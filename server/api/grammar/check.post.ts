export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  const body = await readBody<{ questionId?: string, answer?: unknown }>(event)
  return checkGrammarAnswer(String(body?.questionId ?? ''), body?.answer, viewer)
})
