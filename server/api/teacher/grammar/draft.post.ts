export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const body = (await readBody<{ title?: string, level?: string, notes?: string, visibility?: string }>(event)) ?? {}
  return draftGrammarTopic(user, body)
})
