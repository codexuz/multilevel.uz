// Joins a room (a private one with its invite code).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = await readBody<{ code?: string } | null>(event).catch(() => null)
  const room = await joinRoom(getRouterParam(event, 'id')!, user.id, typeof body?.code === 'string' ? body.code : null)
  return { id: room.id, status: room.status }
})
