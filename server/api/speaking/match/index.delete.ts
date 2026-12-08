// Stops looking for a partner.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return leaveQueue(user.id)
})
