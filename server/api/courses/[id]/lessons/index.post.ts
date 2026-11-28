// A new curriculum item (LESSON | QUIZ | ASSIGNMENT) in the course.
export default defineEventHandler(async (event) => {
  const { course } = await requireCourseTeacher(event, String(getRouterParam(event, 'id')))
  const created = await addLesson(course, (await readBody(event)) ?? {})
  return { id: created.id, itemType: created.itemType, title: created.title, primaryExerciseId: created.primaryExerciseId }
})
