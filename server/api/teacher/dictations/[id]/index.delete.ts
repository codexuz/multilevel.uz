export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  return deleteDictation(user, String(getRouterParam(event, 'id') ?? ''))
})
