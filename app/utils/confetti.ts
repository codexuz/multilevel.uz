/**
 * A confetti burst drawn on a throwaway full-screen canvas: paper strips and dots in the answer-tile
 * colours, thrown up from a point, falling with drag and a little flutter. The canvas removes itself
 * when the last piece is off screen. Nothing happens for people who ask for reduced motion.
 */
export interface ConfettiOptions {
  /** How many pieces. */
  count?: number
  /** Where they come from, as fractions of the window (0..1). */
  origin?: { x: number, y: number }
  /** How wide the throw fans out, in degrees. */
  spread?: number
  /** Launch speed in px per frame. */
  power?: number
  /** Throw from both bottom corners instead of one point (a finale). */
  cannons?: boolean
}

const COLOURS = ['#e11d48', '#2563eb', '#f59e0b', '#059669', '#a855f7', '#f8fafc']

interface Piece { x: number, y: number, vx: number, vy: number, w: number, h: number, rot: number, vr: number, flip: number, colour: string, round: boolean }

export function fireConfetti(opts: ConfettiOptions = {}) {
  if (!import.meta.client) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:100'
  document.body.appendChild(canvas)
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = window.innerWidth
  const H = window.innerHeight
  canvas.width = W * dpr
  canvas.height = H * dpr
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.remove()
    return
  }
  ctx.scale(dpr, dpr)

  const count = opts.count ?? 140
  const spread = ((opts.spread ?? 70) * Math.PI) / 180
  const power = opts.power ?? Math.max(14, H / 42)
  const throws = opts.cannons
    ? [{ x: 0, y: H, angle: -Math.PI / 3 }, { x: W, y: H, angle: (-2 * Math.PI) / 3 }]
    : [{ x: (opts.origin?.x ?? 0.5) * W, y: (opts.origin?.y ?? 0.6) * H, angle: -Math.PI / 2 }]

  const pieces: Piece[] = []
  for (let i = 0; i < count; i++) {
    const from = throws[i % throws.length]!
    const angle = from.angle + (Math.random() - 0.5) * spread
    const speed = power * (0.55 + Math.random() * 0.6)
    const round = Math.random() < 0.25
    pieces.push({
      x: from.x,
      y: from.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: round ? 7 : 6 + Math.random() * 6,
      h: round ? 7 : 10 + Math.random() * 8,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.35,
      flip: Math.random() * Math.PI * 2,
      colour: COLOURS[Math.floor(Math.random() * COLOURS.length)]!,
      round
    })
  }

  const started = performance.now()
  function frame(now: number) {
    ctx!.clearRect(0, 0, W, H)
    let alive = 0
    for (const p of pieces) {
      p.vx *= 0.985
      p.vy = p.vy * 0.985 + 0.42
      p.x += p.vx + Math.sin(p.flip) * 0.6
      p.y += p.vy
      p.rot += p.vr
      p.flip += 0.12
      if (p.y > H + 30) continue
      alive++
      ctx!.save()
      ctx!.translate(p.x, p.y)
      ctx!.rotate(p.rot)
      ctx!.scale(1, Math.cos(p.flip))
      ctx!.fillStyle = p.colour
      if (p.round) {
        ctx!.beginPath()
        ctx!.arc(0, 0, p.w / 2, 0, Math.PI * 2)
        ctx!.fill()
      } else {
        ctx!.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      }
      ctx!.restore()
    }
    if (alive && now - started < 7000) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}

/** True when the person asked the system for less motion. */
export function prefersReducedMotion() {
  return import.meta.client && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
