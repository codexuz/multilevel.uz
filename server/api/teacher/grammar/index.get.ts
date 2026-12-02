export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const topics = await myGrammarTopics(user)
  return { topics }
})
