// My task bank (?archived=1 for the archived ones), newest first, with how often each is set and handed in.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  return teacherTaskList(user.id, getQuery(event).archived === '1')
})
