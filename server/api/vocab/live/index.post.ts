export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const body = await readBody(event)
  return createVocabLiveGame(user, body ?? {})
})
