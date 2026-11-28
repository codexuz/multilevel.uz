// Lists all student submissions for an assignment (course teacher or admin).
export default defineEventHandler(async (event) => {
  const { lesson } = await requireLessonTeacher(event, String(getRouterParam(event, 'id')))
  return {
    config: configOfAssignment(lesson),
    submissions: await listCourseAssignmentSubmissions(lesson)
  }
})
