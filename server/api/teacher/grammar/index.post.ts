export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  return createGrammarTopic(user, body)
})
