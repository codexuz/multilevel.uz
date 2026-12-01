// The quizzes of my courses, by course and lesson, to set as homework.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  return teacherQuizzes(user)
})
