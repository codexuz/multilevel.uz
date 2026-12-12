import type { Peer } from 'crossws'
import type { TalkLine } from '../../../shared/utils/talk'

/**
 * The live speaking call (pages/tutor/talk.vue). The browser sends the microphone as 16-bit mono
 * PCM (24 kHz) in binary frames and a few small JSON frames ({"type":"end"}); this passes the
 * audio to Deepgram's voice agent and back, and tells the page what is happening:
 *   { type: 'ready', sessionId, left, topic }   the agent is set up; the clock starts
 *   { type: 'state', state }                    listening | thinking | speaking
 *   { type: 'text', role, content }             a line of the conversation
 *   { type: 'interrupt' }                       the learner started talking: stop Mee's audio
 *   { type: 'ended', sessionId, seconds, reason } the call is over (user | timeup | error | closed)
 *   { type: 'error', code }                     unavailable | limit | busy | agent
 * Binary frames back are Mee's voice, the same PCM. The day's minutes are counted here, and the
 * call is closed when they run out.
 */
interface Call {
  userId: string
  upstream: WebSocket | null
  sessionId: string | null
  readyAt: number | null
  topic: string
  transcript: TalkLine[]
  timers: ReturnType<typeof setTimeout>[]
  done: boolean
}

const calls = new Map<string, Call>()
/** One call at a time per learner: another tab is told it is busy. */
const callOf = new Map<string, string>()

const send = (peer: Peer, msg: Record<string, unknown>) => {
  try {
    peer.send(JSON.stringify(msg))
  } catch {}
}

async function finish(peer: Peer, reason: 'user' | 'timeup' | 'error' | 'closed') {
  const call = calls.get(peer.id)
  if (!call || call.done) return
  call.done = true
  call.timers.forEach(t => clearTimeout(t))
  calls.delete(peer.id)
  if (callOf.get(call.userId) === peer.id) callOf.delete(call.userId)
  try {
    call.upstream?.close()
  } catch {}
  const seconds = call.readyAt ? Math.round((Date.now() - call.readyAt) / 1000) : 0
  if (call.sessionId) await endTalk(call.sessionId, seconds, call.transcript).catch(e => console.error('[talk] not saved:', e))
  if (reason !== 'closed') {
    send(peer, { type: 'ended', sessionId: call.sessionId, seconds, reason })
    try {
      peer.close(1000, reason)
    } catch {}
  }
}

/** A small JSON frame from the page (audio frames are binary and much longer). */
function control(bytes: Uint8Array): { type?: string } | null {
  if (bytes.length > 256 || bytes[0] !== 0x7B) return null
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

export default defineWebSocketHandler({
  async upgrade(request) {
    const token = accessTokenOf(request.headers.get('cookie'))
    if (!token) throw new Response('Unauthorized', { status: 401 })
    try {
      const user = await userFromToken(token)
      request.context.userId = user.id
    } catch {
      throw new Response('Unauthorized', { status: 401 })
    }
  },

  async open(peer) {
    const userId = String(peer.context.userId ?? '')
    if (!userId) return peer.close(4401, 'unauthorized')
    if (!talkEnabled()) {
      send(peer, { type: 'error', code: 'unavailable' })
      return peer.close(1000, 'unavailable')
    }
    const earlier = callOf.get(userId)
    if (earlier && calls.has(earlier)) {
      send(peer, { type: 'error', code: 'busy' })
      return peer.close(1000, 'busy')
    }
    const today = await talkToday(userId)
    if (today.left < 5) {
      send(peer, { type: 'error', code: 'limit' })
      return peer.close(1000, 'limit')
    }

    const call: Call = { userId, upstream: null, sessionId: null, readyAt: null, topic: today.topic, transcript: [], timers: [], done: false }
    calls.set(peer.id, call)
    callOf.set(userId, peer.id)
    call.sessionId = await startTalk(userId, today.topic)
    const settings = await agentSettings(userId, today.topic)

    // The key goes as the subprotocol Deepgram reads it from ("token", key).
    const upstream = new WebSocket(TALK_AGENT_URL(), ['token', process.env.DEEPGRAM_API_KEY!])
    upstream.binaryType = 'arraybuffer'
    call.upstream = upstream
    // Set up within 15 seconds, or give up.
    call.timers.push(setTimeout(() => {
      if (!call.readyAt) {
        send(peer, { type: 'error', code: 'agent' })
        void finish(peer, 'error')
      }
    }, 15_000))

    upstream.onmessage = (ev) => {
      if (call.done) return
      if (typeof ev.data !== 'string') {
        try {
          peer.send(new Uint8Array(ev.data as ArrayBuffer))
        } catch {}
        return
      }
      let msg: { type?: string, role?: string, content?: string, description?: string, code?: string }
      try {
        msg = JSON.parse(ev.data)
      } catch {
        return
      }
      switch (msg.type) {
        case 'Welcome':
          upstream.send(JSON.stringify(settings))
          break
        case 'SettingsApplied': {
          call.readyAt = Date.now()
          // The day's minutes: the call ends when they run out.
          call.timers.push(setTimeout(() => void finish(peer, 'timeup'), today.left * 1000))
          const keepAlive = setInterval(() => {
            if (upstream.readyState === WebSocket.OPEN) upstream.send('{"type":"KeepAlive"}')
          }, 8000)
          call.timers.push(keepAlive as unknown as ReturnType<typeof setTimeout>)
          send(peer, { type: 'ready', sessionId: call.sessionId, left: today.left, topic: today.topic })
          break
        }
        case 'ConversationText': {
          const role = msg.role === 'user' ? 'user' : 'assistant'
          const content = String(msg.content ?? '').trim()
          if (!content) break
          call.transcript.push({ role, text: content })
          send(peer, { type: 'text', role, content })
          break
        }
        case 'UserStartedSpeaking':
          send(peer, { type: 'interrupt' })
          send(peer, { type: 'state', state: 'listening' })
          break
        case 'AgentThinking':
          send(peer, { type: 'state', state: 'thinking' })
          break
        case 'AgentStartedSpeaking':
          send(peer, { type: 'state', state: 'speaking' })
          break
        case 'AgentAudioDone':
          send(peer, { type: 'state', state: 'listening' })
          break
        case 'Error':
          console.error('[talk] agent error:', msg.code, msg.description)
          send(peer, { type: 'error', code: 'agent' })
          void finish(peer, 'error')
          break
      }
    }
    upstream.onerror = () => {
      if (call.done) return
      send(peer, { type: 'error', code: 'agent' })
      void finish(peer, 'error')
    }
    upstream.onclose = () => {
      if (!call.done) void finish(peer, call.readyAt ? 'user' : 'error')
    }
  },

  message(peer, message) {
    const call = calls.get(peer.id)
    if (!call || call.done) return
    const bytes = message.uint8Array()
    const ctl = control(bytes)
    if (ctl) {
      if (ctl.type === 'end') void finish(peer, 'user')
      return
    }
    if (call.readyAt && call.upstream?.readyState === WebSocket.OPEN) call.upstream.send(bytes as Uint8Array<ArrayBuffer>)
  },

  close(peer) {
    void finish(peer, 'closed')
  },

  error(peer) {
    void finish(peer, 'error')
  }
})
