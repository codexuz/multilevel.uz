// Grades a single quiz question on the fly when the quiz enables the Check button or immediate feedback.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const exercise = await findExercise(String(getRouterParam(event, 'id')))
  return checkSingleQuestion(user, exercise, (await readBody(event)) ?? {})
})
