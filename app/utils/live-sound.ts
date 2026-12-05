/**
 * Synthesized Web Audio sound effects, background music controller, and shared visual constants
 * for Live Classroom Vocabulary Games.
 */

export type LiveSoundKind = 'join' | 'tick' | 'correct' | 'wrong' | 'reveal' | 'podium' | 'count' | 'swoosh' | 'drum'
/** Two loops only: the calm one (lobby, standings) and the tense one (countdown, questions). */
export type GameMusicTrack = 'lobby' | 'question'

export const GAME_MUSIC_URLS: Record<GameMusicTrack, string> = {
  lobby: '/lobby_sound.mp3',
  question: '/question.ogg'
}

export interface KahootTileStyle {
  /** The tile's shape as a character (components/game/TileShape.vue draws it on screen). */
  shape: string
  bg: string
  hover: string
  ring: string
  bar: string
}

/** 4 classic Kahoot-style answer tile styles (high contrast, distinct shape for color-blind accessibility). */
export const KAHOOT_TILES: readonly KahootTileStyle[] = [
  { shape: '▲', bg: 'bg-rose-600 text-white', hover: 'hover:bg-rose-500 active:scale-[0.98]', ring: 'ring-rose-400', bar: 'bg-rose-500' },
  { shape: '◆', bg: 'bg-blue-600 text-white', hover: 'hover:bg-blue-500 active:scale-[0.98]', ring: 'ring-blue-400', bar: 'bg-blue-500' },
  { shape: '●', bg: 'bg-amber-500 text-white', hover: 'hover:bg-amber-400 active:scale-[0.98]', ring: 'ring-amber-300', bar: 'bg-amber-500' },
  { shape: '■', bg: 'bg-emerald-600 text-white', hover: 'hover:bg-emerald-500 active:scale-[0.98]', ring: 'ring-emerald-400', bar: 'bg-emerald-500' }
] as const

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (!import.meta.client) return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) audioCtx = new Ctor()
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

function tone(ctx: AudioContext, freq: number, start: number, duration: number, type: OscillatorType = 'sine', gain = 0.12) {
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(gain, start + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.connect(g)
  g.connect(ctx.destination)
  osc.start(start)
  osc.stop(start + duration + 0.02)
}

/** A filtered noise rush, rising: the sound of the standings shuffling. */
function sweep(ctx: AudioContext, start: number, duration: number) {
  const len = Math.floor(ctx.sampleRate * duration)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buf
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 1.4
  filter.frequency.setValueAtTime(400, start)
  filter.frequency.exponentialRampToValueAtTime(3200, start + duration)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(0.16, start + duration * 0.35)
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  src.connect(filter)
  filter.connect(g)
  g.connect(ctx.destination)
  src.start(start)
  src.stop(start + duration + 0.02)
}

/** Little ticks while a score counts up, spaced so they read as one rolling counter. */
export function playCountTicks(durationMs: number, muted = false) {
  if (muted || !import.meta.client) return
  const steps = Math.max(3, Math.min(18, Math.round(durationMs / 75)))
  for (let i = 0; i < steps; i++) {
    setTimeout(() => playLiveSound('count', muted), Math.round((i / steps) * durationMs))
  }
}

export function playLiveSound(kind: LiveSoundKind, muted = false) {
  if (muted || !import.meta.client) return
  try {
    const ctx = getAudioContext()
    if (!ctx) return
    const now = ctx.currentTime

    if (kind === 'join') {
      tone(ctx, 523.25, now, 0.09, 'triangle', 0.1)
      tone(ctx, 659.25, now + 0.07, 0.12, 'triangle', 0.1)
    } else if (kind === 'tick') {
      tone(ctx, 880, now, 0.045, 'square', 0.05)
    } else if (kind === 'correct') {
      tone(ctx, 587.33, now, 0.1, 'triangle', 0.14)
      tone(ctx, 880, now + 0.08, 0.18, 'triangle', 0.14)
    } else if (kind === 'wrong') {
      tone(ctx, 240, now, 0.14, 'sawtooth', 0.09)
      tone(ctx, 185, now + 0.11, 0.22, 'sawtooth', 0.09)
    } else if (kind === 'reveal') {
      tone(ctx, 440, now, 0.09, 'sine', 0.1)
      tone(ctx, 554.37, now + 0.08, 0.09, 'sine', 0.1)
      tone(ctx, 659.25, now + 0.16, 0.18, 'sine', 0.12)
    } else if (kind === 'podium') {
      const notes = [523.25, 659.25, 783.99, 1046.5]
      notes.forEach((n, i) => tone(ctx, n, now + i * 0.11, i === 3 ? 0.42 : 0.14, 'triangle', 0.14))
    } else if (kind === 'count') {
      tone(ctx, 1320 + Math.random() * 180, now, 0.035, 'square', 0.025)
    } else if (kind === 'swoosh') {
      sweep(ctx, now, 0.38)
    } else if (kind === 'drum') {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(150, now)
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.22)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.exponentialRampToValueAtTime(0.45, now + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32)
      osc.connect(g)
      g.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.35)
    }
  } catch {
    // Audio playback can fail silently if user hasn't interacted with the page yet.
  }
}

/**
 * Looping background music player for games (lobby music + waiting-for-answers music).
 * Handles browser autoplay restrictions gracefully by unlocking on the first user gesture.
 */
export function createGameMusicPlayer(defaultOpts: { volume?: number } = {}) {
  const baseVolume = defaultOpts.volume ?? 0.35
  const elements: Partial<Record<GameMusicTrack, HTMLAudioElement>> = {}
  let activeTrack: GameMusicTrack | null = null
  let desiredTrack: GameMusicTrack | null = null
  let desiredMuted = false
  let desiredVolume = baseVolume
  let unlockAttached = false

  function getEl(track: GameMusicTrack): HTMLAudioElement | null {
    if (!import.meta.client) return null
    let el = elements[track]
    if (!el) {
      el = new Audio(GAME_MUSIC_URLS[track])
      el.loop = true
      el.preload = 'auto'
      elements[track] = el
    }
    return el
  }

  function detachUnlock() {
    if (!unlockAttached || !import.meta.client) return
    unlockAttached = false
    window.removeEventListener('pointerdown', onUnlock)
    window.removeEventListener('keydown', onUnlock)
  }

  function onUnlock() {
    detachUnlock()
    if (desiredTrack && !desiredMuted) {
      playTrack(desiredTrack, desiredVolume, false)
    }
  }

  function attachUnlock() {
    if (unlockAttached || !import.meta.client) return
    unlockAttached = true
    window.addEventListener('pointerdown', onUnlock, { passive: true })
    window.addEventListener('keydown', onUnlock, { passive: true })
  }

  const ALL_TRACKS: readonly GameMusicTrack[] = ['lobby', 'question']

  function pauseAll(reset = false) {
    for (const key of ALL_TRACKS) {
      const el = elements[key]
      if (!el) continue
      el.pause()
      if (reset) el.currentTime = 0
    }
    activeTrack = null
  }

  function playTrack(track: GameMusicTrack, volume: number, restart: boolean) {
    const el = getEl(track)
    if (!el) return
    for (const key of ALL_TRACKS) {
      if (key === track) continue
      const otherEl = elements[key]
      if (otherEl) {
        otherEl.pause()
        otherEl.currentTime = 0
      }
    }
    el.volume = Math.max(0, Math.min(1, volume))
    const switching = restart || activeTrack !== track
    if (switching) {
      el.currentTime = 0
    }
    activeTrack = track
    if (!el.paused && !switching) return
    const p = el.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Autoplay blocked before first gesture — wait for next pointer/key interaction.
        attachUnlock()
      })
    }
  }

  function sync(track: GameMusicTrack | null, muted: boolean, opts?: { restart?: boolean, volume?: number }) {
    desiredTrack = track
    desiredMuted = muted
    desiredVolume = opts?.volume ?? baseVolume
    if (!import.meta.client) return
    if (muted || !track) {
      detachUnlock()
      pauseAll(!track)
      return
    }
    playTrack(track, desiredVolume, !!opts?.restart)
  }

  function stop() {
    desiredTrack = null
    detachUnlock()
    pauseAll(true)
  }

  return { sync, stop }
}

export function formatLivePin(pin: string): string {
  const clean = pin.replace(/\D/g, '')
  return clean.length === 6 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean
}
