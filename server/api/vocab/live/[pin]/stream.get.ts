// The live game's state over SSE: the host's screen (?role=host) or a player's phone (?playerId&token).
export default defineEventHandler(async (event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  const q = getQuery(event)
  const opts = q.role === 'host'
    ? await requireTeacher(event).then(u => ({ role: 'host' as const, hostUserId: u.id, hostRole: u.role }))
    : { role: 'player' as const, playerId: String(q.playerId ?? ''), token: String(q.token ?? '') }

  // Checked before the stream opens, so a bad PIN or session answers with a plain error.
  const stream = createEventStream(event)
  let detach: () => void
  try {
    detach = await attachVocabLiveStream(pin, opts, stream)
  } catch (err) {
    await stream.close()
    throw err
  }
  const heartbeat = setInterval(() => {
    stream.push(JSON.stringify({ type: 'ping' })).catch(() => {})
  }, 20000)
  stream.onClosed(async () => {
    clearInterval(heartbeat)
    detach()
    await stream.close()
  })
  return stream.send()
})
