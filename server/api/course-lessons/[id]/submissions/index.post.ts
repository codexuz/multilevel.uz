// Student submits (or resubmits) a course assignment.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const lesson = await findLesson(String(getRouterParam(event, 'id')))
  return submitCourseAssignment(user, lesson, (await readBody(event)) ?? {})
})
