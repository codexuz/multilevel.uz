import { joinRoomHub } from '../../../../utils/speaking-hub'

// A member's live connection to their room: its state as it changes, and the voice connection's
// messages from the others' browsers.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const roomId = getRouterParam(event, 'id')!
  if (!(await canConnect(roomId, user.id))) throw createError({ statusCode: 403, message: 'Join the room first' })
  const stream = createEventStream(event)
  const leave = joinRoomHub(roomId, { userId: user.id, push: m => stream.push(m), close: () => stream.close() }, () => {
    leaveRoom(roomId, user.id).catch(e => console.error('[speaking] leave failed:', e))
  })
  // The first news goes out once the response has started (pushing before it would wait forever).
  roomView(roomId, user.id).then(view => stream.push(JSON.stringify({ type: 'room', room: view }))).catch(() => {})
  broadcastRoom(roomId).catch(() => {})
  const heartbeat = setInterval(() => stream.push(JSON.stringify({ type: 'ping' })).catch(() => {}), 20_000)
  stream.onClosed(async () => {
    clearInterval(heartbeat)
    leave()
    broadcastRoom(roomId).catch(() => {})
    await stream.close()
  })
  return stream.send()
})
