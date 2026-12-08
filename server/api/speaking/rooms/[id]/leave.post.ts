// Leaves a room.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  await leaveRoom(getRouterParam(event, 'id')!, user.id)
  return { ok: true }
})
