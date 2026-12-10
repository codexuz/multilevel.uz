// A dictation as its studio edits it, with how often it has been played.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  return teacherDictation(user, String(getRouterParam(event, 'id') ?? ''))
})
