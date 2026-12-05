import type { LmsQuestionDto } from '#shared/utils/lms'
import { GRAMMAR_ISLAND_META, type GrammarLevel } from '#shared/utils/grammar'

export interface GrammarWorksheetData {
  title: string
  level: string
  summary: string | null
  explanation: string | null
  mistakes: string | null
  slug: string
  author: string | null
  games: Array<{
    title: string
    questions: LmsQuestionDto[]
  }>
}

/*
 * The printable grammar worksheet (A4, jsPDF). It is coloured by the topic's CEFR level, set in Nunito (the
 * app's face, with Cyrillic and Uzbek Latin), and meant to survive a black-and-white office printer: colour
 * marks the level and highlights, never carries meaning alone. Page one carries the title block, the
 * learner's name, class, date and score fields; the rule, the common mistakes and the practice tasks follow;
 * the answer key starts on its own page so a teacher can keep it back.
 */

// ---------- fonts ----------

let cachedFonts: Record<'regular' | 'italic' | 'bold' | 'black', string> | null = null

async function fetchFontBase64(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to load font ${url}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

async function loadFonts() {
  if (cachedFonts) return cachedFonts
  const [regular, italic, bold, black] = await Promise.all(
    ['Regular', 'Italic', 'Bold', 'Black'].map(w => fetchFontBase64(`/fonts/nunito/Nunito-${w}.ttf`))
  )
  cachedFonts = { regular: regular!, italic: italic!, bold: bold!, black: black! }
  return cachedFonts
}

// ---------- pictures ----------

interface Pic { data: string, w: number, h: number, alias: string }

/** Bitmaps decode most formats; an <img> also takes SVG. */
async function decodePicture(blob: Blob): Promise<{ width: number, height: number, close?: () => void } & CanvasImageSource | null> {
  try {
    return await createImageBitmap(blob)
  } catch {
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      if (!img.naturalWidth) {
        img.width = 600
        img.height = 400
      } else {
        img.width = img.naturalWidth
        img.height = img.naturalHeight
      }
      return img
    } catch {
      return null
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    }
  }
}

/**
 * A question's or answer's picture as a JPEG for the PDF (transparent parts on white, at most 1000px).
 * Our own paths load directly; storage and Unsplash pictures come through the topic's worksheet-image
 * route, which the browser may read. A picture that does not load is left out.
 */
async function loadPicture(ref: string, slug: string, alias: string): Promise<Pic | null> {
  try {
    const src = ref.startsWith('/') || ref.startsWith('data:image/')
      ? ref
      : `/api/grammar/${encodeURIComponent(slug)}/worksheet-image?url=${encodeURIComponent(ref)}`
    const res = await fetch(src)
    if (!res.ok) return null
    const blob = await res.blob()
    const bmp = await decodePicture(blob)
    if (!bmp) return null
    // Vector pictures are drawn at full size; photos are only ever scaled down.
    const vector = blob.type.includes('svg')
    const scale = vector ? 1000 / Math.max(bmp.width, bmp.height) : Math.min(1, 1000 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * scale))
    canvas.height = Math.max(1, Math.round(bmp.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close?.()
    return { data: canvas.toDataURL('image/jpeg', 0.86), w: canvas.width, h: canvas.height, alias }
  } catch {
    return null
  }
}

// ---------- colour ----------

type RGB = [number, number, number]
const INK: RGB = [15, 23, 42]
const BODY: RGB = [30, 41, 59]
const MUTED: RGB = [71, 85, 105]
const RULE_LINE: RGB = [148, 163, 184]
const HAIR: RGB = [226, 232, 240]
const GOOD: RGB = [21, 128, 61]
const BAD: RGB = [185, 28, 28]
const WHITE: RGB = [255, 255, 255]

const hexRgb = (hex: string): RGB => {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map(i => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
const LEVEL_NAME: Record<string, string> = {
  A1: 'Beginner', A2: 'Elementary', B1: 'Intermediate', B2: 'Upper-intermediate', C1: 'Advanced', C2: 'Proficient'
}

// ---------- text helpers ----------

function decodeHtml(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, '\'')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}
const stripTags = (html: string) => decodeHtml(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim()

type Icon = 'arrow' | 'check' | 'cross'
interface TextRun { text: string, b?: boolean, i?: boolean, mark?: boolean, strike?: boolean, color?: RGB }
interface IconRun { icon: Icon, color?: RGB }
interface BlankRun { blank: number }
type Run = TextRun | IconRun | BlankRun

/** Turns ✓ ✗ → into drawn icons and ___ into a write-on gap, so no glyph stands in for an icon. */
function explode(runs: Run[]): Run[] {
  const out: Run[] = []
  for (const r of runs) {
    if (!('text' in r)) {
      out.push(r)
      continue
    }
    for (const part of r.text.split(/(→|->|↔|✓|✔|✗|✘|_{2,})/)) {
      if (!part) continue
      if (part === '→' || part === '->' || part === '↔') out.push({ icon: 'arrow', color: MUTED })
      else if (part === '✓' || part === '✔') out.push({ icon: 'check', color: GOOD })
      else if (part === '✗' || part === '✘') out.push({ icon: 'cross', color: BAD })
      else if (/^_{2,}$/.test(part)) out.push({ blank: Math.min(90, 18 + part.length * 8) })
      else out.push({ ...r, text: part })
    }
  }
  return out
}
const plain = (text: string, extra: Omit<TextRun, 'text'> = {}): Run[] => explode([{ text, ...extra }])

function inlineRuns(node: Node, st: Omit<TextRun, 'text'> = {}): Run[] {
  if (node.nodeType === 3) return [{ text: (node.textContent ?? '').replace(/\s+/g, ' '), ...st }]
  if (node.nodeType !== 1) return []
  const tag = (node as Element).tagName.toLowerCase()
  if (tag === 'br') return [{ text: ' ', ...st }]
  const next = tag === 'strong' || tag === 'b' || tag === 'mark'
    ? { ...st, b: true, mark: true }
    : tag === 'em' || tag === 'i'
      ? { ...st, i: true }
      : tag === 'code' ? { ...st, b: true } : st
  return Array.from(node.childNodes).flatMap(n => inlineRuns(n, next))
}
function trimRuns(runs: Run[]): Run[] {
  const out = runs.filter(r => !('text' in r) || r.text.length)
  const first = out[0]
  const last = out[out.length - 1]
  if (first && 'text' in first) out[0] = { ...first, text: first.text.trimStart() }
  if (last && 'text' in last) out[out.length - 1] = { ...(out[out.length - 1] as TextRun), text: (out[out.length - 1] as TextRun).text.trimEnd() }
  return explode(out)
}

type Block
  = | { kind: 'heading', text: string }
    | { kind: 'paragraph', runs: Run[] }
    | { kind: 'bullet', runs: Run[], n?: number }
    | { kind: 'tip', runs: Run[] }
    | { kind: 'table', rows: string[][] }

/** The rule's HTML (paragraphs, h3, lists, a form table, a tip) as printable blocks. */
function parseBlocks(html: string | null | undefined): Block[] {
  if (!html?.trim()) return []
  if (typeof DOMParser === 'undefined') {
    const text = stripTags(html)
    return text ? [{ kind: 'paragraph', runs: plain(text) }] : []
  }
  const root = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstElementChild
  const blocks: Block[] = []
  const walk = (el: Element) => {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3) {
        const runs = trimRuns(inlineRuns(child))
        if (runs.length) blocks.push({ kind: 'paragraph', runs })
        continue
      }
      if (child.nodeType !== 1) continue
      const c = child as Element
      const tag = c.tagName.toLowerCase()
      if (/^h[1-6]$/.test(tag)) {
        const text = c.textContent?.replace(/\s+/g, ' ').trim()
        if (text) blocks.push({ kind: 'heading', text })
      } else if (tag === 'ul' || tag === 'ol') {
        Array.from(c.querySelectorAll(':scope > li')).forEach((li, i) => {
          const runs = trimRuns(inlineRuns(li))
          if (runs.length) blocks.push({ kind: 'bullet', runs, n: tag === 'ol' ? i + 1 : undefined })
        })
      } else if (tag === 'table') {
        const rows = Array.from(c.querySelectorAll('tr'))
          .map(tr => Array.from(tr.querySelectorAll('th, td')).map(td => td.textContent?.replace(/\s+/g, ' ').trim() ?? ''))
          .filter(r => r.some(Boolean))
        if (rows.length) blocks.push({ kind: 'table', rows })
      } else if (tag === 'blockquote') {
        const runs = trimRuns(inlineRuns(c))
        const first = runs[0]
        if (first && 'text' in first) runs[0] = { ...first, text: first.text.replace(/^tip\s*[:\-–]\s*/i, '') }
        if (runs.length) blocks.push({ kind: 'tip', runs })
      } else if (tag === 'p' || !c.querySelector('p, ul, ol, table, h1, h2, h3, h4, blockquote')) {
        const runs = trimRuns(inlineRuns(c))
        if (runs.length) blocks.push({ kind: 'paragraph', runs })
      } else {
        walk(c)
      }
    }
  }
  if (root) walk(root)
  return blocks
}

interface Mistake { wrong: string, right: string, why: string | null }
/** "✗ wrong → ✓ right (why)" lines; anything else is kept as text. */
function parseMistakes(html: string | null | undefined): Array<Mistake | { runs: Run[] }> {
  if (!html?.trim()) return []
  const items = typeof DOMParser !== 'undefined'
    ? Array.from(new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').querySelectorAll('li, p'))
        .filter(el => !el.querySelector('li, p'))
        .map(el => el.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    : stripTags(html).split(/(?=✗)/)
  return items.filter(Boolean).map((line) => {
    const m = line.match(/^[✗✘×]\s*(.+?)\s*(?:→|->)\s*[✓✔]\s*(.+?)\s*(?:\((.+)\)|[-–—:]\s+(.+))?\s*$/)
    return m ? { wrong: m[1]!, right: m[2]!, why: m[3] ?? m[4] ?? null } : { runs: plain(line) }
  })
}

function deterministicShuffle<T>(arr: readonly T[], seed: string): T[] {
  const out = [...arr]
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    const j = Math.abs(h) % (i + 1)
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

function formatAnswerKey(q: LmsQuestionDto): string {
  const cfg = q.config ?? {}
  const acc = q.acceptedAnswers
  if (q.type === 'SINGLE_CHOICE' || q.type === 'MCQ') {
    const keys = Array.isArray(acc) ? acc.map(k => String(k).toUpperCase()) : []
    return keys.map((k) => {
      const opt = (cfg.options ?? []).find(o => String(o.key).toUpperCase() === k)
      return opt?.text ? `${k}  ${opt.text}` : k
    }).join(', ') || '—'
  }
  if (q.type === 'SENTENCE_BUILD') {
    if (Array.isArray(acc) && acc.length) return acc.join(' / ')
    return (cfg.words ?? []).join(' ') || '—'
  }
  if (q.type === 'ERROR_SPOT') {
    const tokens = tokenizeErrorSentence(q.context)
    const wrong = typeof cfg.errorIndex === 'number' ? tokens[cfg.errorIndex] : ''
    const corr = Array.isArray(acc) && acc.length ? acc.join(' / ') : ''
    return wrong && corr ? `${wrong} → ${corr}` : (corr || wrong || '—')
  }
  if (q.type === 'SHORT_ANSWER' || q.type === 'TRANSLATION' || q.type === 'TRUE_FALSE') {
    return Array.isArray(acc) && acc.length ? acc.join(' / ') : '—'
  }
  if (q.type === 'NOTE_COMPLETION' || q.type === 'SUMMARY_COMPLETION' || q.type === 'SUMMARY_DRAG_DROP') {
    if (acc && !Array.isArray(acc)) {
      return Object.entries(acc).map(([n, vals]) => {
        const list = Array.isArray(vals) ? vals : [String(vals)]
        const display = q.type === 'SUMMARY_DRAG_DROP'
          ? list.map(k => (cfg.wordBank ?? []).find(w => w.key === k)?.text ?? k).join(' / ')
          : list.join(' / ')
        return `(${n}) ${display}`
      }).join('     ')
    }
    return '—'
  }
  if (q.type === 'ORDER') {
    return (cfg.items ?? []).map(it => it.text).join(' → ') || '—'
  }
  if (q.type === 'MATCHING') {
    const pairs = cfg.pairs ?? []
    const rights = deterministicShuffle(pairs.map(p => p.right.text || ''), q.id)
    return pairs.map((p, i) => `${i + 1}${LETTERS[rights.indexOf(p.right.text || '')] ?? '?'}`).join('   ') || '—'
  }
  if (q.type === 'CATEGORIZE') {
    const items = cfg.sortItems ?? []
    return (cfg.categories ?? []).map(c => `${c.label}: ${items.filter(it => it.category === c.id).map(it => it.text).filter(Boolean).join(', ')}`).join('     ') || '—'
  }
  return Array.isArray(acc) ? acc.join(', ') : '—'
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

const INSTRUCTION: Record<string, string> = {
  SINGLE_CHOICE: 'Circle the correct answer.',
  MCQ: 'Circle the correct answers.',
  TRUE_FALSE: 'Circle True or False.',
  SENTENCE_BUILD: 'Put the words in the right order to make a sentence.',
  ERROR_SPOT: 'Each sentence has one mistake. Underline it and write the correction.',
  MATCHING: 'Match the two halves. Write the letter in the box.',
  CATEGORIZE: 'Write each word in the right group.',
  ORDER: 'Number the items in the right order.',
  TRANSLATION: 'Translate the sentences.',
  SHORT_ANSWER: 'Write your answer on the line.',
  NOTE_COMPLETION: 'Complete the gaps.',
  SUMMARY_COMPLETION: 'Complete the gaps.',
  SUMMARY_DRAG_DROP: 'Complete the gaps with words from the box.'
}

// ---------- the document ----------

/** Builds the worksheet and downloads it as mockmee-grammar-<slug>.pdf. */
export async function downloadGrammarWorksheetPdf(data: GrammarWorksheetData) {
  const [{ jsPDF }, fonts] = await Promise.all([import('jspdf'), loadFonts()])
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.addFileToVFS('Nunito-Regular.ttf', fonts.regular)
  doc.addFont('Nunito-Regular.ttf', 'Nunito', 'normal')
  doc.addFileToVFS('Nunito-Italic.ttf', fonts.italic)
  doc.addFont('Nunito-Italic.ttf', 'Nunito', 'italic')
  doc.addFileToVFS('Nunito-Bold.ttf', fonts.bold)
  doc.addFont('Nunito-Bold.ttf', 'Nunito', 'bold')
  doc.addFileToVFS('Nunito-Black.ttf', fonts.black)
  doc.addFont('Nunito-Black.ttf', 'NunitoBlack', 'normal')
  doc.setLineCap('round')
  doc.setLineJoin('round')

  // Every picture the practice uses, loaded before layout so blocks can be measured.
  const refs = new Set<string>()
  for (const g of data.games) {
    for (const q of g.questions) {
      if (q.imageRef) refs.add(q.imageRef)
      for (const o of q.config?.options ?? []) if (o.imageRef) refs.add(o.imageRef)
    }
  }
  const pics = new Map<string, Pic>()
  await Promise.all([...refs].map(async (ref, i) => {
    const pic = await loadPicture(ref, data.slug, `pic-${i}`)
    if (pic) pics.set(ref, pic)
  }))

  const level = (LEVELS as readonly string[]).includes(data.level) ? data.level as GrammarLevel : 'B1'
  const accent = hexRgb(GRAMMAR_ISLAND_META[level].color)
  const accentInk = mix(accent, [0, 0, 0], 0.38)
  const accentTint = mix(accent, WHITE, 0.9)
  const accentMark = mix(accent, WHITE, 0.72)

  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const left = 50
  const right = pageW - 50
  const contentW = right - left
  const firstTop = 44
  const laterTop = 70
  const bottomY = pageH - 62
  let y = firstTop

  // Drawing goes through these, so a block can be measured (dry) before it is placed.
  let dry = false
  const font = (style: 'normal' | 'italic' | 'bold' | 'black', size: number, color: RGB = BODY) => {
    if (style === 'black') doc.setFont('NunitoBlack', 'normal')
    else doc.setFont('Nunito', style)
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }
  const width = (text: string) => doc.getTextWidth(text)
  const text = (s: string, x: number, base: number, opts?: { align?: 'left' | 'right' | 'center', charSpace?: number }) => {
    if (!dry) doc.text(s, x, base, opts)
  }
  const line = (x1: number, y1: number, x2: number, y2: number, color: RGB = HAIR, w = 0.6) => {
    if (dry) return
    doc.setDrawColor(...color)
    doc.setLineWidth(w)
    doc.line(x1, y1, x2, y2)
  }
  const box = (x: number, top: number, w: number, h: number, r: number, o: { fill?: RGB, stroke?: RGB, lw?: number }) => {
    if (dry) return
    if (o.fill) doc.setFillColor(...o.fill)
    if (o.stroke) {
      doc.setDrawColor(...o.stroke)
      doc.setLineWidth(o.lw ?? 0.6)
    }
    doc.roundedRect(x, top, w, h, r, r, o.fill && o.stroke ? 'FD' : o.fill ? 'F' : 'S')
  }
  /** A picture fitted inside maxW x maxH: on its own with a hairline frame, or centred in a cell; returns its height. */
  const picture = (p: Pic, x: number, top: number, maxW: number, maxH: number, center = false) => {
    const s = Math.min(maxW / p.w, maxH / p.h)
    const pw = p.w * s
    const ph = p.h * s
    const px = center ? x + (maxW - pw) / 2 : x
    const py = center ? top + (maxH - ph) / 2 : top
    if (!dry) {
      doc.addImage(p.data, 'JPEG', px, py, pw, ph, p.alias, 'FAST')
      if (!center) {
        doc.setDrawColor(...HAIR)
        doc.setLineWidth(0.6)
        doc.rect(px, py, pw, ph)
      }
    }
    return center ? maxH : ph
  }
  const ring = (cx: number, cy: number, r: number, color: RGB, w = 0.8, fill?: RGB) => {
    if (dry) return
    doc.setDrawColor(...color)
    doc.setLineWidth(w)
    if (fill) doc.setFillColor(...fill)
    doc.circle(cx, cy, r, fill ? 'FD' : 'S')
  }
  const icon = (kind: Icon, x: number, base: number, size: number, color: RGB) => {
    if (dry) return
    const s = size * 0.78
    const top = base - size * 0.72
    doc.setDrawColor(...color)
    doc.setLineWidth(Math.max(0.9, size * 0.11))
    if (kind === 'check') {
      doc.line(x + s * 0.08, top + s * 0.52, x + s * 0.38, top + s * 0.82)
      doc.line(x + s * 0.38, top + s * 0.82, x + s * 0.92, top + s * 0.18)
    } else if (kind === 'cross') {
      doc.line(x + s * 0.15, top + s * 0.2, x + s * 0.85, top + s * 0.9)
      doc.line(x + s * 0.85, top + s * 0.2, x + s * 0.15, top + s * 0.9)
    } else {
      const mid = top + s * 0.55
      doc.line(x + s * 0.05, mid, x + s * 0.95, mid)
      doc.line(x + s * 0.62, mid - s * 0.3, x + s * 0.95, mid)
      doc.line(x + s * 0.62, mid + s * 0.3, x + s * 0.95, mid)
    }
  }

  const runningHead = () => {
    font('bold', 8.5, INK)
    const title = doc.splitTextToSize(data.title, contentW * 0.62) as string[]
    text(title[0] ?? data.title, left, 40)
    font('normal', 8.5, MUTED)
    text(`${level} · Grammar worksheet`, right, 40, { align: 'right' })
    line(left, 48, right, 48, HAIR, 0.6)
  }
  const newPage = () => {
    doc.addPage()
    y = laterTop
    runningHead()
  }
  const ensure = (h: number) => {
    if (!dry && y + h > bottomY) newPage()
  }
  /** Draws fn's block whole on one page when it fits on one. */
  const keep = (fn: () => void) => {
    const start = y
    dry = true
    fn()
    const h = y - start
    y = start
    dry = false
    if (h <= bottomY - laterTop) ensure(h)
    fn()
  }
  const measure = (fn: () => void) => {
    const start = y
    const was = dry
    dry = true
    fn()
    const h = y - start
    y = start
    dry = was
    return h
  }

  // ----- rich text: wrap runs into lines and draw them -----
  type Tok = { w: number, run: Run, s?: string, space?: boolean }
  const runFont = (r: TextRun, size: number) => font(r.b ? 'bold' : r.i ? 'italic' : 'normal', size)
  const tokens = (runs: Run[], size: number): Tok[] => runs.flatMap((r): Tok[] => {
    if ('icon' in r) return [{ w: size * 0.95, run: r }]
    if ('blank' in r) return [{ w: r.blank, run: r }]
    runFont(r, size)
    return r.text.split(/(\s+)/).filter(Boolean).map(s => /^\s+$/.test(s)
      ? { w: width(s.replace(/\s/g, ' ')), run: r, s: ' ', space: true }
      : { w: width(s), run: r, s })
  })
  const wrap = (runs: Run[], size: number, maxW: number): Tok[][] => {
    const lines: Tok[][] = [[]]
    let w = 0
    for (const t of tokens(runs, size)) {
      const cur = lines[lines.length - 1]!
      if (t.space && !cur.length) continue
      if (!t.space && w + t.w > maxW && cur.length) {
        while (cur.length && cur[cur.length - 1]!.space) cur.pop()
        lines.push([t])
        w = t.w
      } else {
        cur.push(t)
        w += t.w
      }
    }
    return lines.filter(l => l.length)
  }
  const drawLine = (toks: Tok[], x: number, base: number, size: number, color: RGB) => {
    let cx = x
    for (const t of toks) {
      const r = t.run
      if ('text' in r && r.mark) box(cx - (t.space ? 0 : 0.5), base - size * 0.42, t.w + (t.space ? 0 : 1), size * 0.56, 0, { fill: accentMark })
      cx += t.w
    }
    cx = x
    for (const t of toks) {
      const r = t.run
      if ('icon' in r) icon(r.icon, cx + size * 0.08, base, size, r.color ?? MUTED)
      else if ('blank' in r) line(cx + 2, base + 2, cx + t.w - 2, base + 2, MUTED, 0.7)
      else if (!t.space) {
        runFont(r, size)
        doc.setTextColor(...(r.color ?? color))
        text(t.s!, cx, base)
        if (r.strike) line(cx, base - size * 0.3, cx + t.w, base - size * 0.3, r.color ?? color, 0.7)
      }
      cx += t.w
    }
    return cx - x
  }
  /** Wrapped rich text at the cursor; returns the width of its widest line. */
  const flow = (runs: Run[], o: { size?: number, x?: number, w?: number, lh?: number, color?: RGB, after?: number } = {}) => {
    const size = o.size ?? 10.5
    const x = o.x ?? left
    const lh = size * (o.lh ?? 1.5)
    let widest = 0
    for (const ln of wrap(runs, size, o.w ?? right - x)) {
      ensure(lh)
      widest = Math.max(widest, drawLine(ln, x, y + size * 1.02, size, o.color ?? BODY))
      y += lh
    }
    y += o.after ?? 0
    return widest
  }
  const writeLine = (x = left + 22, w?: number) => {
    ensure(24)
    line(x, y + 19, x + (w ?? right - x), y + 19, RULE_LINE, 0.6)
    y += 24
  }
  /** Words in rounded chips, wrapped. */
  const chips = (words: string[], x: number) => {
    const size = 9.5
    const h = 19
    let cx = x
    ensure(h + 6)
    for (const w of words) {
      font('bold', size, INK)
      const cw = width(w) + 16
      if (cx + cw > right && cx > x) {
        cx = x
        y += h + 6
        ensure(h + 6)
      }
      box(cx, y, cw, h, 6, { fill: accentTint, stroke: mix(accent, WHITE, 0.6), lw: 0.6 })
      font('bold', size, INK)
      text(w, cx + 8, y + 13)
      cx += cw + 6
    }
    y += h + 10
  }

  // ----- the page furniture -----
  const section = (title: string) => {
    const space = y <= laterTop + 2 ? 4 : 22
    ensure(space + 70)
    y += space
    font('black', 17, INK)
    text(title, left, y + 16)
    box(left, y + 24, 26, 3.6, 1.8, { fill: accent })
    y += 40
  }

  // Header: wordmark, level, title, learner fields.
  font('black', 15, INK)
  text('Mockmee', left, y + 13)
  const markW = width('Mockmee')
  font('black', 15, accent)
  text('.uz', left + markW, y + 13)
  font('bold', 9, MUTED)
  text('Grammar worksheet', right, y + 12, { align: 'right' })
  y += 26
  line(left, y, right, y, HAIR, 0.8)
  y += 18

  font('bold', 9, accentInk)
  const pill = `${level} · ${LEVEL_NAME[level]}`
  const pillW = width(pill) + 18
  box(left, y, pillW, 19, 9.5, { fill: accentTint })
  text(pill, left + 9, y + 13)
  // Where the topic sits on the CEFR ladder.
  const ladderX = left + pillW + 14
  LEVELS.forEach((lv, i) => {
    const sx = ladderX + i * 25
    const reached = LEVELS.indexOf(level) >= i
    box(sx, y + 4, 21, 4.5, 2.25, { fill: reached ? accent : HAIR })
    font(lv === level ? 'bold' : 'normal', 6.5, lv === level ? accentInk : MUTED)
    text(lv, sx + 10.5, y + 17, { align: 'center' })
  })
  y += 34

  font('black', 27, INK)
  for (const ln of (doc.splitTextToSize(data.title, contentW) as string[]).slice(0, 3)) {
    text(ln, left, y + 25)
    y += 32
  }
  if (data.summary) flow(plain(data.summary), { size: 12, color: MUTED, lh: 1.4, after: 2 })
  if (data.author) {
    font('normal', 9, MUTED)
    text(`By ${data.author}`, left, y + 10)
    y += 16
  }
  y += 12

  const activeGames = data.games.filter(g => g.questions.length > 0)
  const totalQuestions = activeGames.reduce((n, g) => n + g.questions.length, 0)
  const fields: Array<{ label: string, w: number, suffix?: string }> = [
    { label: 'NAME', w: contentW - 3 * 96 },
    { label: 'CLASS', w: 96 },
    { label: 'DATE', w: 96 },
    ...(totalQuestions ? [{ label: 'SCORE', w: 96, suffix: `/ ${totalQuestions}` }] : [{ label: '', w: 96 }])
  ]
  let fx = left
  for (const f of fields) {
    if (f.label) {
      font('bold', 7, MUTED)
      text(f.label, fx, y + 8, { charSpace: 0.8 })
      line(fx, y + 30, fx + f.w - 14, y + 30, RULE_LINE, 0.7)
      if (f.suffix) {
        font('bold', 10, MUTED)
        text(f.suffix, fx + f.w - 14, y + 27, { align: 'right' })
      }
    }
    fx += f.w
  }
  y += 44

  // ----- the rule -----
  const ruleBlocks = parseBlocks(data.explanation)
  if (ruleBlocks.length) {
    section('The rule')
    for (const b of ruleBlocks) {
      if (b.kind === 'heading') {
        keep(() => {
          y += 8
          ensure(40)
          font('bold', 12, INK)
          text(b.text, left, y + 12)
          y += 20
        })
      } else if (b.kind === 'paragraph') {
        flow(b.runs, { after: 8 })
      } else if (b.kind === 'bullet') {
        keep(() => {
          ensure(16)
          if (b.n) {
            font('bold', 10.5, accentInk)
            text(`${b.n}.`, left + 2, y + 10.7)
          } else if (!dry) {
            doc.setFillColor(...accent)
            doc.circle(left + 5, y + 7.3, 2, 'F')
          }
          flow(b.runs, { x: left + 16, after: 3 })
        })
      } else if (b.kind === 'tip') {
        keep(() => {
          const pad = 12
          const h = measure(() => {
            y += pad
            flow(b.runs, { x: left + pad + 34, w: contentW - pad * 2 - 34 })
            y += pad - 4
          })
          box(left, y, contentW, h, 8, { fill: accentTint, stroke: mix(accent, WHITE, 0.55) })
          font('black', 10.5, accentInk)
          text('Tip', left + pad, y + pad + 10.5)
          y += pad
          flow(b.runs, { x: left + pad + 34, w: contentW - pad * 2 - 34 })
          y += pad - 4 + 10
        })
      } else if (b.kind === 'table') {
        const cols = Math.max(...b.rows.map(r => r.length), 1)
        const colW = contentW / cols
        const size = 9.5
        const rowH = (row: string[], header: boolean) => {
          font(header ? 'bold' : 'normal', size)
          return Math.max(...Array.from({ length: cols }, (_, c) => (doc.splitTextToSize(row[c] ?? '', colW - 16) as string[]).length), 1) * 13 + 12
        }
        const total = b.rows.reduce((h, r, i) => h + rowH(r, i === 0), 0)
        const whole = total < bottomY - laterTop
        const draw = () => {
          y += 4
          const top = y
          b.rows.forEach((row, ri) => {
            const header = ri === 0
            const h = rowH(row, header)
            if (!whole) ensure(h)
            if (header) box(left, y, contentW, h, 0, { fill: accentTint })
            else line(left, y, right, y, HAIR, 0.6)
            for (let c = 0; c < cols; c++) {
              const strong = header || (c === 0 && cols > 2)
              font(strong ? 'bold' : 'normal', size, header ? accentInk : strong ? INK : BODY)
              ;(doc.splitTextToSize(row[c] ?? '', colW - 16) as string[]).forEach((ln, li) => text(ln, left + c * colW + 8, y + 15.5 + li * 13))
            }
            y += h
          })
          if (whole) box(left, top, contentW, y - top, 6, { stroke: mix(accent, WHITE, 0.55), lw: 0.8 })
          y += 14
        }
        if (whole) keep(draw)
        else draw()
      }
    }
  }

  // ----- common mistakes -----
  const mistakes = parseMistakes(data.mistakes)
  if (mistakes.length) {
    section('Common mistakes')
    const amberFill: RGB = [255, 251, 235]
    const amberLine: RGB = [252, 211, 77]
    const pad = 14
    const items = () => {
      for (const m of mistakes) {
        if ('runs' in m) {
          flow(m.runs, { x: left + pad, w: contentW - pad * 2, after: 6 })
          continue
        }
        flow([
          { icon: 'cross', color: BAD },
          { text: ' ' },
          { text: m.wrong, strike: true, color: BAD },
          { text: '  ' },
          { icon: 'arrow', color: MUTED },
          { text: '  ' },
          { icon: 'check', color: GOOD },
          { text: ' ' },
          { text: m.right, b: true, color: GOOD }
        ], { x: left + pad, w: contentW - pad * 2, after: m.why ? 0 : 7 })
        if (m.why) flow(plain(m.why, { i: true }), { x: left + pad + 15, w: contentW - pad * 2 - 15, size: 9.5, color: MUTED, lh: 1.4, after: 8 })
      }
    }
    const h = measure(items) + pad * 2 - 6
    if (h < bottomY - laterTop) {
      ensure(h)
      box(left, y, contentW, h, 8, { fill: amberFill, stroke: amberLine, lw: 0.8 })
      y += pad
      items()
      y += pad - 6 + 6
    } else {
      items()
    }
  }

  // ----- practice -----
  const question = (q: LmsQuestionDto, n: number) => {
    const cfg = q.config ?? {}
    const x = left + 24
    const w = right - x
    ensure(20)
    font('black', 11, accentInk)
    text(String(n), left + 2, y + 11.5)

    const prompt = (fallback: string, size = 10.5) => {
      const p = stripTags(q.prompt || '') || fallback
      if (p) flow(plain(p), { x, size, after: 4 })
      const pic = q.imageRef ? pics.get(q.imageRef) : undefined
      if (pic) {
        const maxW = Math.min(w, 250)
        const h = Math.min(150, pic.h * (maxW / pic.w))
        ensure(h + 10)
        y += 2 + picture(pic, x, y + 2, maxW, 150) + 8
      }
    }

    if (q.type === 'SINGLE_CHOICE' || q.type === 'MCQ' || q.type === 'TRUE_FALSE') {
      prompt('')
      if (q.context) flow(plain(stripTags(q.context)), { x, size: 10, color: MUTED, after: 4 })
      const opts: Array<{ key: string, text: string, pic?: Pic }> = q.type === 'TRUE_FALSE'
        ? [{ key: 'A', text: 'True' }, { key: 'B', text: 'False' }, ...(cfg.allowNotGiven ? [{ key: 'C', text: 'Not given' }] : [])]
        : (cfg.options ?? []).map(o => ({ key: String(o.key).toUpperCase(), text: o.text ?? '', pic: o.imageRef ? pics.get(o.imageRef) : undefined }))
      if (opts.some(o => o.pic)) {
        // Picture answers: a grid of framed cells, the letter and any words under each picture.
        const cols = opts.length <= 4 ? Math.max(2, opts.length) : opts.length % 3 === 0 ? 3 : 4
        const gap = 10
        const cw = (w - gap * (cols - 1)) / cols
        const imgH = Math.min(96, cw * 0.72)
        for (let i = 0; i < opts.length; i += cols) {
          const row = opts.slice(i, i + cols)
          font('normal', 9.5)
          const lines = Math.max(1, ...row.map(o => Math.min(2, (doc.splitTextToSize(o.text, cw - 30) as string[]).length)))
          const cellH = imgH + 12 + lines * 12 + 8
          ensure(cellH + gap)
          row.forEach((o, c) => {
            const cx = x + c * (cw + gap)
            box(cx, y, cw, cellH, 6, { stroke: HAIR, lw: 0.8 })
            if (o.pic) picture(o.pic, cx + 6, y + 6, cw - 12, imgH, true)
            else box(cx + 6, y + 6, cw - 12, imgH, 4, { fill: [248, 250, 252] })
            const ty = y + imgH + 12
            ring(cx + 14, ty + 7, 7, RULE_LINE)
            font('bold', 8, MUTED)
            text(o.key, cx + 14, ty + 9.8, { align: 'center' })
            font('normal', 9.5, BODY)
            ;(doc.splitTextToSize(o.text, cw - 30) as string[]).slice(0, 2).forEach((ln, k) => text(ln, cx + 26, ty + 10.5 + k * 12))
          })
          y += cellH + gap
        }
        y += 12
        return
      }
      font('normal', 10)
      const widest = Math.max(...opts.map(o => width(o.text)), 0) + 30
      const cols = [4, 3, 2].find(c => opts.length % c === 0 && widest <= w / c - 6) ?? [2, 1].find(c => widest <= w / c - 6) ?? 1
      const colW = w / cols
      for (let i = 0; i < opts.length; i += cols) {
        const row = opts.slice(i, i + cols)
        if (cols === 1) {
          const o = row[0]!
          ensure(20)
          ring(x + 8, y + 9, 7.5, RULE_LINE)
          font('bold', 8, MUTED)
          text(o.key, x + 8, y + 11.8, { align: 'center' })
          flow(plain(o.text), { x: x + 24, size: 10, w: w - 24, after: 4 })
          continue
        }
        ensure(22)
        row.forEach((o, c) => {
          const cx = x + c * colW
          ring(cx + 8, y + 9, 7.5, RULE_LINE)
          font('bold', 8, MUTED)
          text(o.key, cx + 8, y + 11.8, { align: 'center' })
          font('normal', 10, BODY)
          text((doc.splitTextToSize(o.text, colW - 30) as string[])[0] ?? '', cx + 22, y + 12.5)
        })
        y += 22
      }
    } else if (q.type === 'SENTENCE_BUILD') {
      prompt('')
      chips(deterministicShuffle([...(cfg.words ?? []), ...(cfg.distractors ?? [])], q.id), x)
      writeLine(x)
    } else if (q.type === 'ERROR_SPOT') {
      prompt('')
      if (q.context) flow(plain(stripTags(q.context)), { x, size: 11.5, color: INK, after: 2 })
      font('bold', 7, MUTED)
      ensure(28)
      text('CORRECTION', x, y + 16, { charSpace: 0.8 })
      line(x + 64, y + 19, right, y + 19, RULE_LINE, 0.6)
      y += 26
    } else if (q.type === 'MATCHING') {
      prompt('')
      const pairs = cfg.pairs ?? []
      const rights = deterministicShuffle(pairs.map(p => p.right.text || ''), q.id)
      const half = (w - 20) / 2
      pairs.forEach((p, i) => {
        const size = 10
        const lh = 15
        font('normal', size)
        const hl = doc.splitTextToSize(p.left.text || '', half - 50) as string[]
        const hr = doc.splitTextToSize(rights[i] ?? '', half - 22) as string[]
        const h = Math.max(hl.length, hr.length) * lh + 8
        ensure(h)
        font('bold', size, accentInk)
        text(`${i + 1}`, x, y + 12)
        font('normal', size, BODY)
        hl.forEach((ln, k) => text(ln, x + 14, y + 12 + k * lh))
        box(x + half - 28, y + 1, 18, 16, 3, { stroke: RULE_LINE, lw: 0.8 })
        font('bold', size, accentInk)
        text(LETTERS[i] ?? '', x + half + 20, y + 12)
        font('normal', size, BODY)
        hr.forEach((ln, k) => text(ln, x + half + 34, y + 12 + k * lh))
        y += h
      })
      y += 2
    } else if (q.type === 'CATEGORIZE') {
      prompt('')
      chips(deterministicShuffle((cfg.sortItems ?? []).map(i => i.text).filter(Boolean), q.id), x)
      const cats = cfg.categories ?? []
      const cols = Math.min(3, Math.max(1, cats.length))
      const cw = (w - (cols - 1) * 10) / cols
      for (let i = 0; i < cats.length; i += cols) {
        ensure(86)
        cats.slice(i, i + cols).forEach((c, k) => {
          const bx = x + k * (cw + 10)
          box(bx, y, cw, 80, 6, { stroke: HAIR, lw: 0.8 })
          box(bx, y, cw, 20, 6, { fill: accentTint })
          font('bold', 9, accentInk)
          text((doc.splitTextToSize(c.label, cw - 16) as string[])[0] ?? '', bx + 8, y + 13.5)
          for (let l = 0; l < 2; l++) line(bx + 8, y + 44 + l * 22, bx + cw - 8, y + 44 + l * 22, HAIR, 0.6)
        })
        y += 90
      }
    } else if (q.type === 'ORDER') {
      prompt('')
      for (const it of deterministicShuffle(cfg.items ?? [], q.id)) {
        ensure(22)
        box(x, y + 1, 18, 16, 3, { stroke: RULE_LINE, lw: 0.8 })
        flow(plain(it.text), { x: x + 28, size: 10, after: 5 })
      }
    } else {
      prompt('')
      let gaps = false
      if (q.context) {
        const ctx = stripTags(q.context)
        gaps = /\{\{\d+\}\}/.test(ctx)
        const runs: Run[] = ctx.split(/(\{\{\d+\}\})/).flatMap((part): Run[] => {
          const m = part.match(/^\{\{(\d+)\}\}$/)
          return m ? [{ text: `(${m[1]})`, b: true, color: accentInk }, { blank: 64 }] : plain(part)
        })
        flow(runs, { x, size: 10.5, lh: 1.75, after: 4 })
      }
      if (q.type === 'SUMMARY_DRAG_DROP' && cfg.wordBank?.length) chips(cfg.wordBank.map(wb => wb.text), x)
      if (!gaps) writeLine(x)
    }
    y += 10
  }

  if (activeGames.length) {
    section('Practice')
    activeGames.forEach((game, gi) => {
      const head = () => {
        ensure(44)
        y += gi ? 8 : 0
        font('bold', 8.5, accentInk)
        const tag = `TASK ${gi + 1}`
        const tw = width(tag) + 4 + 14
        box(left, y, tw, 17, 8.5, { fill: accentTint })
        text(tag, left + 9, y + 12, { charSpace: 0.5 })
        font('bold', 12.5, INK)
        text(game.title, left + tw + 10, y + 13)
        y += 24
        const kind = game.questions[0]?.type ?? ''
        const ins = INSTRUCTION[kind]
        if (ins) flow(plain(ins, { i: true }), { size: 10, color: MUTED, after: 8 })
      }
      // The task's heading stays with its first question.
      keep(() => {
        head()
        question(game.questions[0]!, 1)
      })
      game.questions.slice(1).forEach((q, qi) => keep(() => question(q, qi + 2)))
    })

    // ----- answer key: its own page, for the teacher -----
    newPage()
    section('Answer key')
    flow(plain('For the teacher. Keep this page back before you hand the worksheet out.', { i: true }), { size: 10, color: MUTED, after: 10 })
    activeGames.forEach((game, gi) => {
      keep(() => {
        ensure(40)
        font('bold', 11, INK)
        text(`Task ${gi + 1} · ${game.title}`, left, y + 11)
        y += 20
        const q0 = game.questions[0]!
        flow([{ text: '1', b: true, color: accentInk }, { text: '   ' }, ...plain(formatAnswerKey(q0), { b: true, color: INK })], { size: 10, after: 2 })
        if (q0.explanation) flow(plain(stripTags(q0.explanation)), { x: left + 15, size: 9, color: MUTED, lh: 1.4, after: 6 })
      })
      game.questions.slice(1).forEach((q, qi) => keep(() => {
        flow([{ text: String(qi + 2), b: true, color: accentInk }, { text: '   ' }, ...plain(formatAnswerKey(q), { b: true, color: INK })], { size: 10, after: 2 })
        if (q.explanation) flow(plain(stripTags(q.explanation)), { x: left + 15, size: 9, color: MUTED, lh: 1.4, after: 6 })
      }))
      y += 10
    })
  }

  // ----- every page: footer, and a faint brand mark -----
  const total = doc.getNumberOfPages()
  for (let p = 1; p <= total; p++) {
    doc.setPage(p)
    doc.saveGraphicsState()
    const GState = (doc as unknown as { GState?: new (o: { opacity: number }) => unknown }).GState
    if (GState) doc.setGState(new GState({ opacity: 0.025 }))
    font('black', 64, accent)
    doc.text('Mockmee.uz', pageW / 2, pageH / 2 + 60, { align: 'center', angle: 32 })
    doc.restoreGraphicsState()

    line(left, pageH - 40, right, pageH - 40, HAIR, 0.6)
    font('normal', 8, MUTED)
    doc.textWithLink(`mockmee.uz/grammar/${data.slug}`, left, pageH - 26, { url: `https://mockmee.uz/grammar/${data.slug}` })
    text(`${p} / ${total}`, right, pageH - 26, { align: 'right' })
  }

  const blob = doc.output('blob')
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `mockmee-grammar-${data.slug}.pdf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
