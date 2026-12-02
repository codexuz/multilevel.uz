import type { LmsQuestionDto } from '#shared/utils/lms'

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

let cachedFonts: { regular: string, bold: string } | null = null

async function fetchFontBase64(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to load font ${url}`)
  const buf = await res.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

async function loadUnicodeFonts() {
  if (cachedFonts) return cachedFonts
  const [regular, bold] = await Promise.all([
    fetchFontBase64('/fonts/DejaVuSans.ttf'),
    fetchFontBase64('/fonts/DejaVuSans-Bold.ttf')
  ])
  cachedFonts = { regular, bold }
  return cachedFonts
}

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

function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim()
}

type HtmlBlock
  = | { kind: 'heading', text: string }
    | { kind: 'paragraph', text: string }
    | { kind: 'bullet', text: string }
    | { kind: 'table', rows: string[][] }

/** Parses simple rich-text rule HTML (headings, paragraphs, lists, tables) into printable blocks. */
function parseHtmlBlocks(html: string | null | undefined): HtmlBlock[] {
  if (!html?.trim()) return []
  const blocks: HtmlBlock[] = []
  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser()
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html')
    const root = doc.body.firstElementChild
    if (root) {
      const walk = (el: Element) => {
        for (const child of Array.from(el.children)) {
          const tag = child.tagName.toLowerCase()
          if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
            const t = child.textContent?.replace(/\s+/g, ' ').trim()
            if (t) blocks.push({ kind: 'heading', text: t })
          } else if (tag === 'ul' || tag === 'ol') {
            for (const li of Array.from(child.querySelectorAll(':scope > li'))) {
              const t = li.textContent?.replace(/\s+/g, ' ').trim()
              if (t) blocks.push({ kind: 'bullet', text: t })
            }
          } else if (tag === 'table') {
            const rows: string[][] = []
            for (const tr of Array.from(child.querySelectorAll('tr'))) {
              const cells = Array.from(tr.querySelectorAll('th, td')).map(c => c.textContent?.replace(/\s+/g, ' ').trim() ?? '')
              if (cells.some(Boolean)) rows.push(cells)
            }
            if (rows.length) blocks.push({ kind: 'table', rows })
          } else if (tag === 'p' || tag === 'blockquote') {
            const t = child.textContent?.replace(/\s+/g, ' ').trim()
            if (t) blocks.push({ kind: 'paragraph', text: t })
          } else if (child.children.length) {
            walk(child)
          } else {
            const t = child.textContent?.replace(/\s+/g, ' ').trim()
            if (t) blocks.push({ kind: 'paragraph', text: t })
          }
        }
      }
      walk(root)
      if (blocks.length) return blocks
    }
  }
  const fallback = stripTags(html)
  if (fallback) blocks.push({ kind: 'paragraph', text: fallback })
  return blocks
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
      return opt?.text ? `${k}) ${opt.text}` : k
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
      }).join(' · ')
    }
    return '—'
  }
  if (q.type === 'ORDER') {
    return (cfg.items ?? []).map((it, i) => `${i + 1}. ${it.text}`).join(' → ') || '—'
  }
  if (q.type === 'MATCHING') {
    return (cfg.pairs ?? []).map((p, i) => `${i + 1}. ${p.left.text || '?'} ↔ ${p.right.text || '?'}`).join(' · ') || '—'
  }
  if (q.type === 'CATEGORIZE') {
    const cats = cfg.categories ?? []
    const items = cfg.sortItems ?? []
    return cats.map((c) => {
      const mine = items.filter(it => it.category === c.id).map(it => it.text).filter(Boolean)
      return `${c.label}: ${mine.join(', ')}`
    }).join(' | ') || '—'
  }
  return Array.isArray(acc) ? acc.join(', ') : '—'
}

/**
 * Generates and downloads a branded A4 PDF worksheet for a Grammar Island topic:
 * - Full English, Uzbek & Russian Cyrillic support via embedded DejaVuSans font
 * - Rule + Form Table + Common Mistakes + Printable Exercises + Answer Key
 * - Subtle diagonal "Mockmee.uz" watermark and footer on every page
 */
export async function downloadGrammarWorksheetPdf(data: GrammarWorksheetData) {
  const [{ jsPDF }, fonts] = await Promise.all([import('jspdf'), loadUnicodeFonts()])
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })

  doc.addFileToVFS('DejaVuSans.ttf', fonts.regular)
  doc.addFont('DejaVuSans.ttf', 'DejaVu', 'normal')
  doc.addFileToVFS('DejaVuSans-Bold.ttf', fonts.bold)
  doc.addFont('DejaVuSans-Bold.ttf', 'DejaVu', 'bold')
  doc.setFont('DejaVu', 'normal')

  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const marginX = 46
  const topY = 48
  const bottomY = pageH - 54
  const contentW = pageW - marginX * 2
  let y = topY

  const ensureSpace = (needed: number) => {
    if (y + needed > bottomY) {
      doc.addPage()
      y = topY
    }
  }

  const writeLines = (
    text: string,
    opts: { size?: number, bold?: boolean, color?: [number, number, number], indent?: number, gap?: number, lineHeight?: number } = {}
  ) => {
    const size = opts.size ?? 10
    const indent = opts.indent ?? 0
    const lh = size * (opts.lineHeight ?? 1.4)
    doc.setFont('DejaVu', opts.bold ? 'bold' : 'normal')
    doc.setFontSize(size)
    const c = opts.color ?? [30, 41, 59]
    doc.setTextColor(c[0], c[1], c[2])
    const lines = doc.splitTextToSize(text, contentW - indent) as string[]
    for (const line of lines) {
      ensureSpace(lh + 2)
      doc.text(line, marginX + indent, y + size)
      y += lh
    }
    y += opts.gap ?? 5
  }

  const sectionHeader = (label: string) => {
    ensureSpace(34)
    y += 6
    doc.setFillColor(238, 242, 255)
    doc.roundedRect(marginX, y, contentW, 24, 5, 5, 'F')
    doc.setFont('DejaVu', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(67, 56, 202)
    doc.text(label, marginX + 10, y + 16)
    y += 32
  }

  const drawBlocks = (blocks: HtmlBlock[], accent?: 'mistakes') => {
    for (const b of blocks) {
      if (b.kind === 'heading') {
        y += 4
        writeLines(b.text, { size: 11, bold: true, color: [15, 23, 42], gap: 4 })
      } else if (b.kind === 'paragraph') {
        writeLines(b.text, { size: 10, color: [30, 41, 59], gap: 6 })
      } else if (b.kind === 'bullet') {
        writeLines(`• ${b.text}`, {
          size: 9.5,
          indent: 10,
          color: accent === 'mistakes' ? [153, 27, 27] : [30, 41, 59],
          gap: 4
        })
      } else if (b.kind === 'table' && b.rows.length) {
        const colCount = Math.max(...b.rows.map(r => r.length), 1)
        const colW = contentW / colCount
        doc.setFontSize(9)
        for (let rIdx = 0; rIdx < b.rows.length; rIdx++) {
          const row = b.rows[rIdx]!
          const isHeader = rIdx === 0
          doc.setFont('DejaVu', isHeader ? 'bold' : 'normal')
          const cellLines = Array.from({ length: colCount }, (_, c) =>
            doc.splitTextToSize(row[c] ?? '', colW - 10) as string[]
          )
          const maxLines = Math.max(...cellLines.map(cl => cl.length), 1)
          const rowH = maxLines * 12 + 10
          ensureSpace(rowH + 4)

          if (isHeader) {
            doc.setFillColor(241, 245, 249)
            doc.rect(marginX, y, contentW, rowH, 'F')
          }
          doc.setDrawColor(203, 213, 225)
          doc.setLineWidth(0.5)
          doc.rect(marginX, y, contentW, rowH)

          doc.setTextColor(15, 23, 42)
          for (let c = 0; c < colCount; c++) {
            const x = marginX + c * colW
            if (c > 0) doc.line(x, y, x, y + rowH)
            cellLines[c]!.forEach((ln, li) => {
              doc.text(ln, x + 5, y + 13 + li * 12)
            })
          }
          y += rowH
        }
        y += 8
      }
    }
  }

  // ---- Branded Header Banner ----
  doc.setFillColor(15, 23, 42)
  doc.roundedRect(marginX, y, contentW, 68, 8, 8, 'F')
  doc.setFont('DejaVu', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(165, 180, 252)
  doc.text(`MOCKMEE.UZ  ·  GRAMMAR ISLAND  ·  LEVEL ${data.level}`, marginX + 16, y + 20)

  doc.setFontSize(17)
  doc.setTextColor(255, 255, 255)
  const titleLines = doc.splitTextToSize(data.title, contentW - 32) as string[]
  doc.text(titleLines[0] ?? data.title, marginX + 16, y + 42)

  doc.setFont('DejaVu', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(203, 213, 225)
  const subParts = [data.summary, data.author ? `By ${data.author}` : null].filter(Boolean).join('  •  ')
  if (subParts) {
    const subLines = doc.splitTextToSize(subParts, contentW - 32) as string[]
    doc.text(subLines[0] ?? '', marginX + 16, y + 58)
  }
  y += 82

  // Student info line for classroom printing
  doc.setFont('DejaVu', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(100, 116, 139)
  doc.text('Name: ____________________________________    Date: ________________', marginX, y + 8)
  y += 22

  // ---- Grammar Rule ----
  const ruleBlocks = parseHtmlBlocks(data.explanation)
  if (ruleBlocks.length) {
    sectionHeader('1. GRAMMAR RULE')
    drawBlocks(ruleBlocks)
  }

  // ---- Common Mistakes ----
  const mistakeBlocks = parseHtmlBlocks(data.mistakes)
  if (mistakeBlocks.length) {
    sectionHeader('COMMON MISTAKES')
    drawBlocks(mistakeBlocks, 'mistakes')
  }

  // ---- Printable Exercises ----
  const activeGames = data.games.filter(g => g.questions.length > 0)
  if (activeGames.length) {
    sectionHeader('2. EXERCISES')
    activeGames.forEach((game, gIdx) => {
      ensureSpace(26)
      writeLines(`Task ${gIdx + 1}: ${game.title}`, { size: 11, bold: true, color: [15, 23, 42], gap: 6 })

      game.questions.forEach((q, qIdx) => {
        const cfg = q.config ?? {}
        const num = `${qIdx + 1}.`
        ensureSpace(34)

        if (q.type === 'SINGLE_CHOICE' || q.type === 'MCQ' || q.type === 'TRUE_FALSE') {
          writeLines(`${num} ${q.prompt}`, { size: 10, bold: false, gap: 3 })
          if (q.context) writeLines(stripTags(q.context), { size: 9.5, indent: 14, color: [71, 85, 105], gap: 3 })
          const opts = q.type === 'TRUE_FALSE'
            ? [{ key: 'A', text: 'TRUE' }, { key: 'B', text: 'FALSE' }, ...(cfg.allowNotGiven ? [{ key: 'C', text: 'NOT GIVEN' }] : [])]
            : (cfg.options ?? [])
          const inline = opts.map(o => `[  ] ${o.key}) ${o.text}`).join('     ')
          writeLines(inline, { size: 9.5, indent: 14, color: [51, 65, 85], gap: 7 })
        } else if (q.type === 'SENTENCE_BUILD') {
          const allWords = deterministicShuffle([...(cfg.words ?? []), ...(cfg.distractors ?? [])], q.id)
          writeLines(`${num} ${q.prompt || 'Put the words in the right order.'}`, { size: 10, gap: 2 })
          writeLines(`Words:  ${allWords.join('  /  ')}`, { size: 9.5, bold: true, indent: 14, color: [67, 56, 202], gap: 4 })
          writeLines('Answer: ________________________________________________________________', { size: 9.5, indent: 14, color: [100, 116, 139], gap: 8 })
        } else if (q.type === 'ERROR_SPOT') {
          writeLines(`${num} ${q.prompt || 'Find and correct the mistake.'}`, { size: 10, gap: 2 })
          if (q.context) writeLines(`"${q.context}"`, { size: 10, bold: true, indent: 14, color: [30, 41, 59], gap: 4 })
          writeLines('Mistake → Correction: ___________________________________________________', { size: 9.5, indent: 14, color: [100, 116, 139], gap: 8 })
        } else if (q.type === 'MATCHING') {
          writeLines(`${num} ${q.prompt || 'Match the halves.'}`, { size: 10, gap: 4 })
          const pairs = cfg.pairs ?? []
          const rights = deterministicShuffle(pairs.map(p => p.right.text || ''), q.id)
          const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
          pairs.forEach((p, idx) => {
            writeLines(`${idx + 1}) ${p.left.text || ''}    [ ___ ]        ${letters[idx] ?? ''}) ${rights[idx] ?? ''}`, { size: 9.5, indent: 14, gap: 3 })
          })
          y += 5
        } else if (q.type === 'CATEGORIZE') {
          writeLines(`${num} ${q.prompt || 'Sort the items into the right groups.'}`, { size: 10, gap: 3 })
          const items = deterministicShuffle((cfg.sortItems ?? []).map(i => i.text).filter(Boolean), q.id)
          writeLines(`Items: ${items.join('  ·  ')}`, { size: 9.5, indent: 14, color: [67, 56, 202], gap: 5 })
          for (const cat of cfg.categories ?? []) {
            writeLines(`${cat.label}: ___________________________________________________________`, { size: 9.5, indent: 14, gap: 5 })
          }
          y += 4
        } else if (q.type === 'ORDER') {
          writeLines(`${num} ${q.prompt || 'Put in the right order.'}`, { size: 10, gap: 3 })
          const items = deterministicShuffle(cfg.items ?? [], q.id)
          items.forEach(it => writeLines(`[ ___ ]  ${it.text}`, { size: 9.5, indent: 14, gap: 3 }))
          y += 4
        } else {
          writeLines(`${num} ${q.prompt}`, { size: 10, gap: 3 })
          if (q.context) {
            const printableCtx = stripTags(q.context).replace(/\{\{(\d+)\}\}/g, '(___$1___)')
            writeLines(printableCtx, { size: 9.5, indent: 14, color: [51, 65, 85], gap: 4 })
          }
          if (q.type === 'SUMMARY_DRAG_DROP' && cfg.wordBank?.length) {
            writeLines(`Word bank: ${cfg.wordBank.map(w => w.text).join('  ·  ')}`, { size: 9.5, indent: 14, color: [67, 56, 202], gap: 4 })
          }
          writeLines('Answer: ________________________________________________________________', { size: 9.5, indent: 14, color: [100, 116, 139], gap: 8 })
        }
      })
      y += 6
    })
  }

  // ---- Answer Key on a Fresh Page ----
  if (activeGames.length) {
    doc.addPage()
    y = topY
    sectionHeader('ANSWER KEY')
    activeGames.forEach((game, gIdx) => {
      writeLines(`Task ${gIdx + 1}: ${game.title}`, { size: 10.5, bold: true, color: [15, 23, 42], gap: 4 })
      game.questions.forEach((q, qIdx) => {
        const ans = formatAnswerKey(q)
        const expl = q.explanation ? ` — ${stripTags(q.explanation)}` : ''
        writeLines(`${qIdx + 1}. ${ans}${expl}`, { size: 9.5, indent: 10, color: [30, 41, 59], gap: 3 })
      })
      y += 6
    })
  }

  // ---- Apply Mockmee.uz Diagonal Watermark + Footer on EVERY Page ----
  const totalPages = doc.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)

    // Subtle diagonal watermark across page center
    doc.saveGraphicsState()
    const GStateCtor = (doc as unknown as { GState?: new (opts: { opacity: number }) => unknown }).GState
    if (GStateCtor) doc.setGState(new GStateCtor({ opacity: 0.08 }))
    doc.setFont('DejaVu', 'bold')
    doc.setFontSize(58)
    doc.setTextColor(79, 70, 229)
    doc.text('Mockmee.uz', pageW / 2, pageH / 2 + 40, { align: 'center', angle: 35 })
    doc.restoreGraphicsState()

    // Footer separator & text
    doc.setDrawColor(226, 232, 240)
    doc.setLineWidth(0.5)
    doc.line(marginX, pageH - 36, pageW - marginX, pageH - 36)
    doc.setFont('DejaVu', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(100, 116, 139)
    doc.text(`mockmee.uz/grammar/${data.slug}`, marginX, pageH - 22)
    doc.text(`Page ${p} / ${totalPages}`, pageW - marginX, pageH - 22, { align: 'right' })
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
