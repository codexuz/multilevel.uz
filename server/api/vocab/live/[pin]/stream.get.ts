export default defineEventHandler(async (event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  const q = getQuery(event)
  const role = q.role === 'host' ? 'host' : 'player'

  const opts = role === 'host'
    ? (() => { return requireTeacher(event).then(u => ({ role: 'host' as const, hostUserId: u.id, hostRole: u.role })) })()
    : Promise.resolve({
        role: 'player' as const,
        playerId: String(q.playerId ?? ''),
        token: String(q.token ?? '')
      })

  const resolvedOpts = await opts
  const stream = createEventStream(event)

  let detach: () => void
  try {
    detach = attachVocabLiveStream(pin, resolvedOpts, stream)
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
