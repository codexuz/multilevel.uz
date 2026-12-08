// Accepts the proposed partner; when both have, their room opens.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return acceptMatch(user.id, getRouterParam(event, 'id')!)
})
