/**
 * A Live Speaking room's voice: every member's browser talks straight to every other's (WebRTC, a
 * mesh — rooms hold at most six). The server only passes the browsers' messages on
 * (/api/speaking/rooms/:id/signal, arriving over the room's event stream). Uses the "perfect
 * negotiation" pattern, so it does not matter who calls whom first: the member with the larger id
 * gives way when both call at once.
 *
 * It also measures how loud each person is, so the room can light up whoever is speaking.
 */

interface Peer {
  pc: RTCPeerConnection
  polite: boolean
  makingOffer: boolean
  ignoreOffer: boolean
  /** The other page's id: a new one means they reloaded, and the call starts over. */
  remoteSid: string | null
  audio: HTMLAudioElement
  analyser: AnalyserNode | null
}

export type PeerState = 'connecting' | 'connected' | 'failed'

export function useRoomVoice(roomId: string, myId: string) {
  const sid = Math.random().toString(36).slice(2)
  const micOn = ref(true)
  const micError = ref<string | null>(null)
  const needsTap = ref(false)
  const levels = reactive<Record<string, number>>({})
  const states = reactive<Record<string, PeerState>>({})
  const peers = new Map<string, Peer>()
  let local: MediaStream | null = null
  let localAnalyser: AnalyserNode | null = null
  let ctx: AudioContext | null = null
  let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
  let meter: ReturnType<typeof setInterval> | null = null
  let stopped = false

  const send = (to: string, data: Record<string, unknown>) =>
    $fetch(`/api/speaking/rooms/${roomId}/signal`, { method: 'POST', body: { to, data: { ...data, sid } } }).catch(() => {})

  function analyse(stream: MediaStream) {
    try {
      ctx ??= new AudioContext()
      const a = ctx.createAnalyser()
      a.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(a)
      return a
    } catch {
      return null
    }
  }

  const buf = new Uint8Array(512)
  function level(a: AnalyserNode | null) {
    if (!a) return 0
    a.getByteTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += ((v - 128) / 128) ** 2
    return Math.min(1, Math.sqrt(sum / buf.length) * 4)
  }

  async function start() {
    stopped = false
    try {
      const res = await $fetch<{ iceServers: RTCIceServer[] }>('/api/speaking/ice')
      if (res.iceServers?.length) iceServers = res.iceServers
    } catch {}
    try {
      local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      localAnalyser = analyse(local)
      local.getAudioTracks().forEach(t => (t.enabled = micOn.value))
    } catch (e) {
      micError.value = (e as Error).message || 'Microphone not available'
      micOn.value = false
    }
    if (ctx?.state === 'suspended') ctx.resume().catch(() => {})
    meter = setInterval(() => {
      levels[myId] = micOn.value ? level(localAnalyser) : 0
      for (const [id, p] of peers) levels[id] = level(p.analyser)
    }, 120)
  }

  function makePeer(id: string): Peer {
    const pc = new RTCPeerConnection({ iceServers })
    const audio = new Audio()
    audio.autoplay = true
    const peer: Peer = { pc, polite: myId > id, makingOffer: false, ignoreOffer: false, remoteSid: null, audio, analyser: null }
    if (local) local.getTracks().forEach(t => pc.addTrack(t, local!))
    else pc.addTransceiver('audio', { direction: 'recvonly' })
    states[id] = 'connecting'

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true
        await pc.setLocalDescription()
        send(id, { description: pc.localDescription?.toJSON() })
      } catch (e) {
        console.warn('[voice] offer failed', e)
      } finally {
        peer.makingOffer = false
      }
    }
    pc.onicecandidate = ({ candidate }) => candidate && send(id, { candidate: candidate.toJSON() })
    pc.ontrack = ({ streams, track }) => {
      const stream = streams[0] ?? new MediaStream([track])
      audio.srcObject = stream
      audio.play().then(() => (needsTap.value = false)).catch(() => (needsTap.value = true))
      peer.analyser = analyse(stream)
    }
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState
      states[id] = s === 'connected' ? 'connected' : s === 'failed' ? 'failed' : 'connecting'
      if (s === 'failed') pc.restartIce?.()
    }
    peers.set(id, peer)
    return peer
  }

  function closePeer(id: string) {
    const p = peers.get(id)
    if (!p) return
    p.pc.close()
    p.audio.srcObject = null
    peers.delete(id)
    Reflect.deleteProperty(states, id)
    Reflect.deleteProperty(levels, id)
  }

  /** Calls everyone else who has the room open, and hangs up on those who left. */
  function sync(present: string[]) {
    if (stopped) return
    const others = new Set(present.filter(id => id !== myId))
    for (const id of [...peers.keys()]) if (!others.has(id)) closePeer(id)
    for (const id of others) if (!peers.has(id)) makePeer(id)
  }

  async function onSignal(from: string, data: { sid?: string, description?: RTCSessionDescriptionInit, candidate?: RTCIceCandidateInit }) {
    if (stopped || from === myId) return
    let peer = peers.get(from)
    if (peer && data.sid && peer.remoteSid && peer.remoteSid !== data.sid) {
      closePeer(from)
      peer = undefined
    }
    peer ??= makePeer(from)
    if (data.sid) peer.remoteSid = data.sid
    const { pc } = peer
    try {
      if (data.description) {
        const collision = data.description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable')
        peer.ignoreOffer = !peer.polite && collision
        if (peer.ignoreOffer) return
        await pc.setRemoteDescription(data.description)
        if (data.description.type === 'offer') {
          await pc.setLocalDescription()
          send(from, { description: pc.localDescription?.toJSON() })
        }
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(data.candidate)
        } catch (e) {
          if (!peer.ignoreOffer) throw e
        }
      }
    } catch (e) {
      console.warn('[voice] signal failed', e)
    }
  }

  function setMic(on: boolean) {
    micOn.value = on && !!local
    local?.getAudioTracks().forEach(t => (t.enabled = micOn.value))
  }

  /** Browsers that block sound until a tap: play everything on the tap. */
  function unlock() {
    ctx?.resume().catch(() => {})
    for (const p of peers.values()) p.audio.play().catch(() => {})
    needsTap.value = false
  }

  function stop() {
    stopped = true
    for (const id of [...peers.keys()]) closePeer(id)
    local?.getTracks().forEach(t => t.stop())
    local = null
    if (meter) clearInterval(meter)
    ctx?.close().catch(() => {})
    ctx = null
  }

  onBeforeUnmount(stop)

  return { micOn, micError, needsTap, levels, states, start, sync, onSignal, setMic, unlock, stop, hasMic: () => !!local }
}
