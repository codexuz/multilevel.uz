// Fetches an exercise with its questions (sanitized for students & preview mode, full keys for teachers/admins) and the user's attempts.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const exercise = await findExercise(String(getRouterParam(event, 'id')))
  const q = getQuery(event)
  return getExerciseView(user, exercise, { preview: q.preview === '1' || q.preview === 'true' })
})
