export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  return clonePublicVocabDeck(user, id)
})
