import { joinLobby } from '../../utils/speaking-hub'

// The lobby's live news (rooms opening and filling, how many are online), as Server-Sent Events.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const stream = createEventStream(event)
  const leave = joinLobby({ userId: user.id, push: m => stream.push(m), close: () => stream.close() })
  lobbyChanged()
  const heartbeat = setInterval(() => stream.push(JSON.stringify({ type: 'ping' })).catch(() => {}), 25_000)
  stream.onClosed(async () => {
    clearInterval(heartbeat)
    leave()
    await stream.close()
  })
  return stream.send()
})
