// Teacher/admin grades an assignment submission or requests revision.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  return gradeCourseAssignmentSubmission(user, String(getRouterParam(event, 'id')), (await readBody(event)) ?? {})
})
