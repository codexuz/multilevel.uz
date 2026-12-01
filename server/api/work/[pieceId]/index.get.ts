// A piece of work set for one of my groups: a task (with my hand-ins) or a course quiz.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return workForStudent(user.id, String(getRouterParam(event, 'pieceId')))
})
