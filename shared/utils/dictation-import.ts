import { gapAnswers, splitSentences } from './dictation'

/**
 * Turning a pasted text into a dictation's segments (shared/utils/dictation.ts), in the studio.
 *
 * It takes a plain script, or a worksheet: a script with numbered blanks ("(12) ______",
 * "______ (12)", "12 ______") and its answer key ("1. picnic 2. drinks …", one or many a line;
 * "a / b" gives other spellings). The key may be pasted on its own or after an "Answer key" line.
 * Lines like "Boy:" start a speaker's turn; "1." or "Conversation 2" alone on a line start a section;
 * "Part 2 …" (or blank numbers starting again at 1) starts another part: one recording each, so one
 * dictation each. Page footers ("Page 3 of 9") and what comes before the first part are left out.
 */
export interface ImportedSegment { text: string, speaker?: string, heading?: string }
export interface ImportedPart {
  label: string | null
  segments: ImportedSegment[]
  /** How many blanks it has, answered or not. */
  blanks: number
  /** Blank numbers with no answer in the key: left in the text as they were, to be fixed by hand. */
  missing: number[]
  /** Answer numbers no blank has. */
  unused: number[]
}
export interface WorksheetImport { parts: ImportedPart[], numbered: boolean, keyFound: boolean }

const PAGE_NOISE = /\bpage\s+\d+\s*(?:of|\/)\s*\d+\b/i
const KEY_START = /^\s*(?:answer\s*key|answers?|key)\s*:?\s*$/i
const PART_LINE = /^\s*(?:part|section)\s+(\d+)\b/i
const HEADING_LINE = /^\s*(?:\d{1,3}[.)]|(?:conversation|dialogue|question|extract|recording|text|exercise|task)\s+\d+[.:]?)\s*$/i
const SPEAKER = /^([\p{Lu}][\p{L}\d.'’ -]{0,24}?):\s+(?=\S)/u
const LINE = '(?:_{2,}|…{2,}|\\.{5,})'
/** A blank: numbered before or after its line, a bare "(n)", or a line with no number. */
const BLANK = new RegExp(`\\(\\s*(\\d{1,3})\\s*\\)\\s*${LINE}|${LINE}\\s*\\(\\s*(\\d{1,3})\\s*\\)|(?<![\\w(.])(\\d{1,3})\\s*${LINE}|\\(\\s*(\\d{1,3})\\s*\\)|${LINE}`, 'g')
const BLANK_TEST = new RegExp(LINE)
const NUMBERED = new RegExp(`\\(\\s*\\d{1,3}\\s*\\)\\s*${LINE}|${LINE}\\s*\\(\\s*\\d{1,3}\\s*\\)|(?<![\\w(.])\\d{1,3}\\s*${LINE}`)
const KEY_ITEM = /(?<=^|\s)(?:\((\d{1,3})\)|(\d{1,3})[.):](?!\d))\s*/g

/** An answer key: its parts (numbering that starts again is another part), each number's answer. */
export function parseAnswerKey(text: string): Array<{ no: number | null, answers: Map<number, string> }> {
  const parts: Array<{ no: number | null, answers: Map<number, string> }> = []
  let partNo: number | null = null
  let cur: Map<number, string> | null = null
  const put = (n: number, raw: string) => {
    const answer = gapAnswers(raw.replace(/[[\]]/g, '').replace(/^["“'‘]+|["”'’,;]+$/g, '').replace(/\s*[/|]\s*/g, '|')).join('|')
    if (!answer) return
    if (!cur || cur.has(n)) {
      cur = new Map()
      parts.push({ no: partNo, answers: cur })
      partNo = null
    }
    cur.set(n, answer)
  }
  for (const line of text.normalize('NFKC').replace(/\r/g, '').split('\n')) {
    if (PAGE_NOISE.test(line)) continue
    const part = /\bpart\s+(\d+)/i.exec(line)
    const items = [...line.matchAll(KEY_ITEM)]
    if (!items.length) {
      const one = /^\s*(\d{1,3})\s+(\S.*)$/.exec(line)
      if (one) put(Number(one[1]), one[2]!)
      else if (part) {
        partNo = Number(part[1])
        cur = null
      }
      continue
    }
    if (part && line.indexOf(part[0]) < items[0]!.index!) {
      partNo = Number(part[1])
      cur = null
    }
    items.forEach((m, i) => {
      const end = items[i + 1]?.index ?? line.length
      put(Number(m[1] ?? m[2]), line.slice(m.index! + m[0].length, end).trim())
    })
  }
  return parts
}

interface RawPart { label: string | null, no: number | null, segments: ImportedSegment[] }

const cleanLines = (s: string) => s.normalize('NFKC').replace(/[\r\f\v]/g, '').replace(/\u00a0/g, ' ').split('\n').map(l => l.replace(/\s+/g, ' ').trim())

/** The script's lines as parts and segments, its blanks still as they were written. `whole` is all that was pasted (to find running heads). */
function scriptParts(script: string, whole: string): RawPart[] {
  const all = cleanLines(script)
  // A running header or footer: the same line again and again, with no blank in it.
  const seen = new Map<string, number>()
  for (const l of cleanLines(whole)) if (l.length > 8) seen.set(l, (seen.get(l) ?? 0) + 1)
  const noise = (l: string) => {
    const n = seen.get(l) ?? 0
    return !BLANK_TEST.test(l) && (n >= 3 || (n >= 2 && !/[.?!,]/.test(l) && !SPEAKER.test(l)))
  }
  const lines = all.filter(l => !PAGE_NOISE.test(l) && !noise(l))
  const hasParts = lines.some(l => PART_LINE.test(l) && l.trim().length <= 160)
  const parts: RawPart[] = hasParts ? [] : [{ label: null, no: null, segments: [] }]
  let seg: ImportedSegment | null = null
  let heading: string | undefined
  let gap = false
  for (const t of lines) {
    if (!t) {
      gap = true
      continue
    }
    // An empty line ends a paragraph, unless what follows plainly goes on with it (a page break).
    if (gap && seg && /[.?!…"”’)]$/.test(seg.text) && !/^[\p{Ll}(,.;:_-]/u.test(t)) seg = null
    gap = false
    const part = PART_LINE.exec(t)
    if (part && t.length <= 160) {
      parts.push({ label: t.slice(0, 80), no: Number(part[1]), segments: [] })
      seg = null
      heading = undefined
      continue
    }
    const into = parts.at(-1)
    if (!into) continue
    if (HEADING_LINE.test(t)) {
      heading = t.replace(/[.):]+$/, '')
      seg = null
      continue
    }
    const sp = SPEAKER.exec(t)
    if (sp) {
      seg = { speaker: sp[1]!.trim(), text: t.slice(sp[0].length), ...(heading ? { heading } : {}) }
      into.segments.push(seg)
      heading = undefined
    } else if (seg) {
      seg.text += ` ${t}`
    } else {
      seg = { text: t, ...(heading ? { heading } : {}) }
      into.segments.push(seg)
      heading = undefined
    }
  }
  return parts.filter(p => p.segments.length)
}

/** Without "Part" lines, blank numbers that start again at 1 begin another part. */
function splitOnRestart(part: RawPart): RawPart[] {
  const out: RawPart[] = [{ ...part, segments: [] }]
  let last = 0
  for (const seg of part.segments) {
    const nums = [...seg.text.matchAll(BLANK)].map(m => Number(m[1] ?? m[2] ?? m[3] ?? 0)).filter(Boolean)
    if (nums[0] === 1 && last > 1) out.push({ label: null, no: null, segments: [] })
    if (nums.length) last = nums.at(-1)!
    out.at(-1)!.segments.push(seg)
  }
  if (out.length > 1) out.forEach((p, i) => (p.label = `Part ${i + 1}`))
  return out
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/\s+([.,!?;:…])/g, '$1').trim()

/**
 * A pasted script (and answer key) as segments, one list per part. With `bySentence` each turn or
 * paragraph is cut into sentences (for playing segment by segment); otherwise only very long ones are.
 */
export function parseWorksheet(script: string, key = '', opts: { bySentence?: boolean } = {}): WorksheetImport {
  let text = script
  let keyText = key
  if (!keyText.trim()) {
    const lines = script.replace(/\r/g, '').split('\n')
    const at = lines.findIndex(l => KEY_START.test(l))
    if (at >= 0) {
      // The answer key page's own title, just before it, is not part of the script.
      let end = at
      while (end > 0) {
        const l = lines[end - 1]!.replace(/[\f\v]/g, '').trim()
        if (l && (/[.?!]/.test(l) || BLANK_TEST.test(l) || SPEAKER.test(l))) break
        end--
      }
      text = lines.slice(0, end).join('\n')
      keyText = lines.slice(at + 1).join('\n')
    }
  }
  const keys = parseAnswerKey(keyText)
  const numbered = NUMBERED.test(text)
  let raw = scriptParts(text, `${script}\n${key}`)
  if (raw.length === 1 && raw[0]!.no == null) raw = splitOnRestart(raw[0]!)

  const parts = raw.map((p, pi): ImportedPart => {
    const answers = (p.no != null ? keys.find(k => k.no === p.no) : undefined)?.answers ?? keys[pi]?.answers
    let last = 0
    const used = new Set<number>()
    const missing: number[] = []
    let blanks = 0
    const segments: ImportedSegment[] = []
    for (const seg of p.segments) {
      const body = tidy(seg.text.replace(BLANK, (m: string, a?: string, b?: string, c?: string, bare?: string) => {
        let n: number
        if (a ?? b ?? c) n = Number(a ?? b ?? c)
        else if (bare) {
          if (Number(bare) !== last + 1) return m
          n = Number(bare)
        } else {
          if (numbered) return m
          n = last + 1
        }
        last = n
        blanks++
        const answer = answers?.get(n)
        if (!answer) {
          missing.push(n)
          return numbered || bare ? m : ` (${n}) ___ `
        }
        used.add(n)
        return ` [${answer}] `
      }))
      if (!body && !seg.heading) continue
      const pieces = opts.bySentence || body.length > 600 ? splitSentences(body) : [body]
      pieces.forEach((s, i) => segments.push({
        text: s,
        ...(i === 0 && seg.speaker ? { speaker: seg.speaker } : {}),
        ...(i === 0 && seg.heading ? { heading: seg.heading } : {})
      }))
    }
    const unused = answers ? [...answers.keys()].filter(n => !used.has(n)).sort((x, y) => x - y) : []
    return { label: p.label, segments: segments.filter(s => s.text), blanks, missing, unused }
  })
  return { parts, numbered, keyFound: keys.some(k => k.answers.size > 0) }
}
