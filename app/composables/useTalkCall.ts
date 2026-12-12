import type { TalkLine } from '#shared/utils/talk'

/**
 * The live speaking call in the browser (pages/tutor/talk.vue): the microphone goes to the server
 * (server/routes/_ws/talk.ts) as 16-bit mono PCM at 24 kHz, and Mee's voice comes back the same way
 * and is played as it arrives. When the learner starts talking over Mee, her voice stops at once.
 */
export type TalkState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error'
export type TalkError = 'mic' | 'unavailable' | 'limit' | 'busy' | 'agent' | 'network'

const RATE = 24000
/** Turns the microphone (whatever its rate) into 24 kHz 16-bit frames of 1024 samples. */
const CAPTURE = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / ${RATE}; this.pos = 0; this.out = new Int16Array(1024); this.n = 0 }
  push(v) {
    const s = v < -1 ? -1 : v > 1 ? 1 : v
    this.out[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff
    if (this.n === this.out.length) { this.port.postMessage(this.out.buffer.slice(0)); this.n = 0 }
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    for (; this.pos < ch.length; this.pos += this.ratio) {
      const i = Math.floor(this.pos), f = this.pos - i
      const a = ch[i], b = i + 1 < ch.length ? ch[i + 1] : a
      this.push(a + (b - a) * f)
    }
    this.pos -= ch.length
    return true
  }
}
registerProcessor('pcm-capture', PcmCapture)
`

export function useTalkCall() {
  const state = ref<TalkState>('idle')
  const error = ref<TalkError | null>(null)
  const lines = ref<TalkLine[]>([])
  const topic = ref('')
  /** Seconds of the day left when the call began, and when it began (the clock on screen). */
  const left = ref(0)
  const readyAt = ref<number | null>(null)
  const now = ref(Date.now())
  const muted = ref(false)
  /** How loud the one talking is now (0..1), for the orb. */
  const level = ref(0)
  const sessionId = ref<string | null>(null)
  const seconds = ref(0)

  let ws: WebSocket | null = null
  let ctx: AudioContext | null = null
  let stream: MediaStream | null = null
  let capture: AudioWorkletNode | null = null
  let micLevel: AnalyserNode | null = null
  let voiceLevel: AnalyserNode | null = null
  let playHead = 0
  let carry: Uint8Array | null = null
  const playing = new Set<AudioBufferSourceNode>()
  let raf = 0
  let clock: ReturnType<typeof setInterval> | null = null

  const remaining = computed(() => (readyAt.value ? Math.max(0, left.value - Math.floor((now.value - readyAt.value) / 1000)) : left.value))
  const live = computed(() => state.value === 'listening' || state.value === 'thinking' || state.value === 'speaking')

  function rms(a: AnalyserNode | null) {
    if (!a) return 0
    const buf = new Float32Array(a.fftSize)
    a.getFloatTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += v * v
    return Math.min(1, Math.sqrt(sum / buf.length) * 4)
  }
  /**
   * The voice of whoever is talking now, as `out.length` bands from about 150 Hz to 4 kHz (0..1),
   * for the orb's edge. Silent while muted or between turns.
   */
  let bins: Uint8Array<ArrayBuffer> | null = null
  function bands(out: Float32Array) {
    out.fill(0)
    const a = state.value === 'speaking' ? voiceLevel : state.value === 'listening' && !muted.value ? micLevel : null
    if (!a || !ctx) return out
    if (!bins || bins.length !== a.frequencyBinCount) bins = new Uint8Array(a.frequencyBinCount)
    a.getByteFrequencyData(bins)
    const hz = ctx.sampleRate / a.fftSize
    const lo = Math.max(1, Math.floor(150 / hz))
    const hi = Math.min(bins.length - 1, Math.ceil(4000 / hz))
    for (let b = 0; b < out.length; b++) {
      // Spaced on a log scale, as the ear hears them.
      const from = Math.floor(lo * (hi / lo) ** (b / out.length))
      const to = Math.max(from + 1, Math.floor(lo * (hi / lo) ** ((b + 1) / out.length)))
      let sum = 0
      for (let i = from; i < to; i++) sum += bins[i]!
      out[b] = Math.min(1, (sum / (to - from) / 255) ** 1.4 * 1.6)
    }
    return out
  }

  function meter() {
    const target = state.value === 'speaking' ? rms(voiceLevel) : muted.value ? 0 : rms(micLevel)
    level.value = level.value * 0.7 + target * 0.3
    raf = requestAnimationFrame(meter)
  }

  /** Mee's voice: PCM frames queued one after another. */
  function play(data: ArrayBuffer) {
    if (!ctx || !voiceLevel) return
    let bytes = new Uint8Array(data)
    if (carry) {
      const joined = new Uint8Array(carry.length + bytes.length)
      joined.set(carry)
      joined.set(bytes, carry.length)
      bytes = joined
      carry = null
    }
    if (bytes.length % 2) {
      carry = bytes.slice(-1)
      bytes = bytes.slice(0, -1)
    }
    if (!bytes.length) return
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2)
    const samples = new Float32Array(pcm.length)
    for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i]! / 0x8000
    const buffer = ctx.createBuffer(1, samples.length, RATE)
    buffer.copyToChannel(samples, 0)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.connect(voiceLevel)
    const at = Math.max(ctx.currentTime + 0.04, playHead)
    src.start(at)
    playHead = at + buffer.duration
    playing.add(src)
    src.onended = () => playing.delete(src)
  }
  /** The learner talked over Mee: stop her voice now. */
  function hush() {
    for (const src of playing) {
      try {
        src.stop()
      } catch {}
    }
    playing.clear()
    playHead = ctx?.currentTime ?? 0
  }

  function onMessage(ev: MessageEvent) {
    if (typeof ev.data !== 'string') return play(ev.data as ArrayBuffer)
    let msg: { type: string, [k: string]: unknown }
    try {
      msg = JSON.parse(ev.data)
    } catch {
      return
    }
    switch (msg.type) {
      case 'ready':
        sessionId.value = String(msg.sessionId)
        left.value = Number(msg.left) || 0
        topic.value = String(msg.topic ?? topic.value)
        readyAt.value = Date.now()
        state.value = 'listening'
        break
      case 'state':
        if (live.value) state.value = msg.state as TalkState
        break
      case 'interrupt':
        hush()
        break
      case 'text':
        lines.value = [...lines.value, { role: msg.role === 'user' ? 'user' : 'assistant', text: String(msg.content) }]
        break
      case 'error':
        error.value = (msg.code as TalkError) ?? 'agent'
        break
      case 'ended':
        sessionId.value = (msg.sessionId as string | null) ?? sessionId.value
        seconds.value = Number(msg.seconds) || 0
        finish(error.value && !readyAt.value ? 'error' : 'ended')
        break
    }
  }

  async function start() {
    if (live.value || state.value === 'connecting') return
    error.value = null
    lines.value = []
    readyAt.value = null
    sessionId.value = null
    seconds.value = 0
    state.value = 'connecting'
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch {
      error.value = 'mic'
      state.value = 'error'
      return
    }
    ctx = new AudioContext()
    await ctx.resume()
    const url = URL.createObjectURL(new Blob([CAPTURE], { type: 'application/javascript' }))
    await ctx.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const mic = ctx.createMediaStreamSource(stream)
    micLevel = ctx.createAnalyser()
    micLevel.fftSize = 512
    micLevel.smoothingTimeConstant = 0.75
    capture = new AudioWorkletNode(ctx, 'pcm-capture')
    mic.connect(micLevel)
    mic.connect(capture)
    voiceLevel = ctx.createAnalyser()
    voiceLevel.fftSize = 512
    voiceLevel.smoothingTimeConstant = 0.75
    voiceLevel.connect(ctx.destination)
    playHead = ctx.currentTime

    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/_ws/talk`)
    ws.binaryType = 'arraybuffer'
    ws.onmessage = onMessage
    ws.onclose = () => {
      if (state.value !== 'ended' && state.value !== 'error') {
        if (!error.value && !readyAt.value) error.value = 'network'
        finish(readyAt.value ? 'ended' : 'error')
      }
    }
    capture.port.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
      if (ws?.readyState !== WebSocket.OPEN || !readyAt.value) return
      ws.send(muted.value ? new ArrayBuffer(ev.data.byteLength) : ev.data)
    }
    raf = requestAnimationFrame(meter)
    clock = setInterval(() => (now.value = Date.now()), 250)
  }

  /** Hang up: the server saves the call and says how long it was. */
  function stop() {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'end' }))
    else finish('ended')
  }

  function release() {
    cancelAnimationFrame(raf)
    if (clock) clearInterval(clock)
    clock = null
    hush()
    stream?.getTracks().forEach(tr => tr.stop())
    stream = null
    capture?.port.close()
    capture = null
    void ctx?.close().catch(() => {})
    ctx = null
    level.value = 0
  }
  function finish(to: 'ended' | 'error') {
    if (readyAt.value && !seconds.value) seconds.value = Math.round((Date.now() - readyAt.value) / 1000)
    state.value = to
    release()
    try {
      ws?.close()
    } catch {}
    ws = null
  }

  onBeforeUnmount(() => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'end' }))
    finish('ended')
  })

  return { state, error, lines, topic, left, remaining, live, muted, level, bands, sessionId, seconds, start, stop }
}
