// The course as a JSON file ("mockmee/course"), for its teacher or an admin, to download.
export default defineEventHandler(async (event) => {
  const { course } = await requireCourseTeacher(event, String(getRouterParam(event, 'id')))
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="${courseFileName(course.slug)}"`)
  return exportCourse(course.id)
})
