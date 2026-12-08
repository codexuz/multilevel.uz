// The Daily Topic: today's question, the student's answer, and the answers others shared.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return dailyState(user.id)
})
