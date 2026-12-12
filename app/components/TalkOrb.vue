<script setup lang="ts">
/**
 * The live orb of the speaking call: a ball of light whose edge follows the voice of whoever is
 * talking (frequency bands from `bands`) and whose colours swirl inside it. Cool blues while the
 * learner talks, violet and pink while Mee does, a quicker swirl while Mee thinks, a slow breath
 * while connecting. Drawn on a canvas each frame; still (only growing with the voice) for people
 * who ask for reduced motion.
 */
type OrbState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error'

const props = defineProps<{
  state: OrbState
  /** How loud the one talking is (0..1). */
  level: number
  /** Fills the array with the voice's bands (0..1). */
  bands: (out: Float32Array) => Float32Array
}>()

const canvas = ref<HTMLCanvasElement | null>(null)

type RGB = [number, number, number]
const hex = (h: string): RGB => [Number.parseInt(h.slice(1, 3), 16), Number.parseInt(h.slice(3, 5), 16), Number.parseInt(h.slice(5, 7), 16)]
/** Four lights per state: the glow first, then the three that swirl. */
const PALETTES: Record<OrbState, RGB[]> = {
  idle: ['#5b63d6', '#3b82f6', '#8b5cf6', '#22d3ee'].map(hex),
  connecting: ['#5b63d6', '#4f6bd8', '#7c6fe0', '#5aa6d8'].map(hex),
  listening: ['#3b82f6', '#22d3ee', '#6366f1', '#a5f3fc'].map(hex),
  thinking: ['#7c5cff', '#22d3ee', '#a78bfa', '#f0abfc'].map(hex),
  speaking: ['#8b5cf6', '#ec4899', '#6366f1', '#f9a8d4'].map(hex),
  ended: ['#5b63d6', '#3b82f6', '#8b5cf6', '#22d3ee'].map(hex),
  error: ['#9f4b5b', '#e11d48', '#7c3aed', '#fda4af'].map(hex)
}
/** How fast the lights go round, per state. */
const SWIRL: Record<OrbState, number> = { idle: 0.3, connecting: 0.35, listening: 0.6, thinking: 1.8, speaking: 0.9, ended: 0.2, error: 0.2 }

const BANDS = 8
const POINTS = 120

let raf = 0
let stop = () => {}

onMounted(() => {
  const el = canvas.value
  const found = el?.getContext('2d')
  if (!el || !found) return
  const g: CanvasRenderingContext2D = found
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const colours: RGB[] = PALETTES[props.state].map(c => [...c] as RGB)
  const raw = new Float32Array(BANDS)
  const smooth = new Float32Array(BANDS)
  let level = 0
  let spin = 0
  let swirl = SWIRL[props.state]
  let last = performance.now()
  let size = 0

  const fit = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    size = el.clientWidth
    el.width = Math.round(size * dpr)
    el.height = Math.round(size * dpr)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  fit()
  const resize = new ResizeObserver(fit)
  resize.observe(el)

  const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`

  /** The edge's push out at angle `a`: the bands mirrored round the ball, plus a slow wobble. */
  function push(a: number, t: number) {
    // The same on both sides: the high voice at the top, the low at the bottom, smooth at both.
    const u = (1 - Math.sin(a)) / 2 * (BANDS - 1)
    const i = Math.floor(u)
    const f = u - i
    const band = smooth[i]! * (1 - f) + smooth[Math.min(BANDS - 1, i + 1)]! * f
    const wobble = Math.sin(a * 3 + t * 1.1) * 0.5 + Math.sin(a * 5 - t * 1.7) * 0.3 + Math.sin(a * 2 + t * 0.6) * 0.2
    const calm = props.state === 'connecting' || props.state === 'thinking' ? 0.025 : 0.012
    return band * 0.16 + wobble * (calm + level * 0.06)
  }

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    const t = now / 1000

    // Ease toward what is happening now.
    const target = PALETTES[props.state]
    for (let k = 0; k < colours.length; k++) {
      for (let c = 0; c < 3; c++) colours[k]![c]! += (target[k]![c]! - colours[k]![c]!) * Math.min(1, dt * 3)
    }
    swirl += (SWIRL[props.state] - swirl) * Math.min(1, dt * 2)
    spin += dt * (swirl + level * 1.2)
    level += (props.level - level) * Math.min(1, dt * 12)
    props.bands(raw)
    for (let b = 0; b < BANDS; b++) {
      const up = raw[b]! > smooth[b]! ? 18 : 6
      smooth[b]! += (raw[b]! - smooth[b]!) * Math.min(1, dt * up)
    }

    const cx = size / 2
    const cy = size / 2
    const breath = props.state === 'connecting' ? Math.sin(t * 3) * 0.03 : props.state === 'thinking' ? Math.sin(t * 5) * 0.015 : 0
    const R = size * 0.27 * (1 + level * 0.14 + breath)
    g.clearRect(0, 0, size, size)

    // The edge, round through the points' midpoints.
    const path = new Path2D()
    const pts: [number, number][] = []
    for (let p = 0; p < POINTS; p++) {
      const a = (p / POINTS) * Math.PI * 2
      const r = R * (1 + (still ? 0 : push(a, t)))
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
    const mid = (p: number) => {
      const a = pts[p % POINTS]!
      const b = pts[(p + 1) % POINTS]!
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const
    }
    const m0 = mid(0)
    path.moveTo(m0[0], m0[1])
    for (let p = 1; p <= POINTS; p++) {
      const c = pts[p % POINTS]!
      const m = mid(p)
      path.quadraticCurveTo(c[0], c[1], m[0], m[1])
    }
    path.closePath()

    // The glow round it, fading out before the canvas ends.
    const halo = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, Math.min(size / 2, R * (1.5 + level * 0.35)))
    halo.addColorStop(0, rgba(colours[0]!, 0.5 + level * 0.25))
    halo.addColorStop(1, rgba(colours[0]!, 0))
    g.fillStyle = halo
    g.fillRect(0, 0, size, size)

    // The ball: a deep base, then the lights swirling in it.
    g.save()
    g.clip(path)
    const base = g.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R * 1.2)
    base.addColorStop(0, rgba(colours[0]!, 1))
    base.addColorStop(1, rgba(colours[0]!.map(v => v * 0.35) as RGB, 1))
    g.fillStyle = base
    g.fillRect(0, 0, size, size)
    g.globalCompositeOperation = 'lighter'
    for (let k = 1; k < 4; k++) {
      const a = (still ? 0 : spin) * (k % 2 ? 1 : -1.3) + (k * Math.PI * 2) / 3
      const reach = R * (0.42 + 0.12 * Math.sin(t * 0.7 + k))
      const x = cx + Math.cos(a) * reach
      const y = cy + Math.sin(a) * reach
      const light = g.createRadialGradient(x, y, 0, x, y, R * (0.95 + level * 0.3))
      light.addColorStop(0, rgba(colours[k]!, 0.6))
      light.addColorStop(1, rgba(colours[k]!, 0))
      g.fillStyle = light
      g.fillRect(0, 0, size, size)
    }
    // A soft shine at the top, as on glass.
    g.globalCompositeOperation = 'source-over'
    const shine = g.createRadialGradient(cx - R * 0.3, cy - R * 0.45, 0, cx - R * 0.3, cy - R * 0.45, R * 0.7)
    shine.addColorStop(0, 'rgba(255,255,255,0.22)')
    shine.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = shine
    g.fillRect(0, 0, size, size)
    g.restore()

    // A fine bright rim.
    g.strokeStyle = rgba([255, 255, 255], 0.1 + level * 0.25)
    g.lineWidth = 1.25
    g.stroke(path)

    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)
  stop = () => {
    cancelAnimationFrame(raf)
    resize.disconnect()
  }
})

onBeforeUnmount(() => stop())
</script>

<template>
  <canvas
    ref="canvas"
    class="block aspect-square"
    aria-hidden="true"
  />
</template>
