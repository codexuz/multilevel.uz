// Says no to the proposed partner (they go back to waiting).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return leaveQueue(user.id, getRouterParam(event, 'id')!)
})
