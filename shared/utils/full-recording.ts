/**
 * A Listening section's full recording, when its parts have no recording of their own: the
 * recording is transcribed once, each part's stretch of it is found (by the AI, or by the spoken
 * "Part Two…" announcements) and a teacher confirms it. A confirmed part can then be played on its
 * own, followed in its transcript and explained, like a part with its own recording.
 */

/** A timed line of a transcript, in seconds. */
export interface Cue { start: number, end: number, text: string }

/** Where a part is in the full recording, in seconds. */
export interface AudioRange { start: number, end: number }

export const CUT_STATUSES = ['SUGGESTED', 'CONFIRMED'] as const
export type CutStatus = (typeof CUT_STATUSES)[number]

function cueTime(s: string) {
  const parts = s.trim().replace(',', '.').split(':')
  if (parts.length === 3) return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number.parseFloat(parts[2]!)
  if (parts.length === 2) return Number(parts[0]) * 60 + Number.parseFloat(parts[1]!)
  return Number.parseFloat(s) || 0
}

/** Timed cues from a WebVTT or SRT file; none when the file is plain text. */
export function parseCues(raw: string): Cue[] {
  const cues: Cue[] = []
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!line.includes('-->')) continue
    const [a, b] = line.split('-->')
    const text: string[] = []
    while (i + 1 < lines.length && lines[i + 1]!.trim() !== '') text.push(lines[++i]!.replace(/<[^>]*>/g, '').trim())
    if (text.length) cues.push({ start: cueTime(a!), end: cueTime((b ?? '').trim().split(/\s+/)[0]!), text: text.join(' ') })
  }
  return cues
}

/** A section item's place in the full recording when it is usable (with `confirmedOnly`, only once a teacher confirmed it). */
export function rangeOf(item: { audioStart?: number | null, audioEnd?: number | null, cutStatus?: string | null } | null | undefined, confirmedOnly = true): AudioRange | null {
  if (!item || item.audioStart == null || item.audioEnd == null || !(item.audioEnd > item.audioStart)) return null
  if (confirmedOnly ? item.cutStatus !== 'CONFIRMED' : !item.cutStatus) return null
  return { start: item.audioStart, end: item.audioEnd }
}

/** The cues heard within a range (a cue counts when most of it falls inside). */
export function cuesIn(cues: readonly Cue[], range: AudioRange | null | undefined, margin = 0): Cue[] {
  if (!range) return [...cues]
  const from = range.start - margin
  const to = range.end + margin
  return cues.filter((c) => {
    const mid = (c.start + c.end) / 2
    return mid >= from && mid < to
  })
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty']

/** A number up to 49 as words ("twenty-one"). */
export function numberWords(n: number): string {
  if (n < 20) return ONES[n] ?? String(n)
  const t = TENS[Math.floor(n / 10)] ?? ''
  return n % 10 ? `${t}[ -]?${ONES[n % 10]}` : t
}

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, '\'').replace(/\s+/g, ' ')

/** Whether a line announces a part: "Part Two", "Section 2", "Now turn to part 2" (not "the end of part two"). */
export function announcesPart(text: string, n: number): boolean {
  const word = `(?:${n}|${numberWords(n)})`
  return new RegExp(`(?<!end of )\\b(?:part|section)\\s+${word}\\b`, 'i').test(norm(text))
}

/** Whether a line reads the first questions of a part ("Questions 11 to 15", "questions eleven to twenty"). */
export function announcesQuestion(text: string, n: number): boolean {
  const word = `(?:${n}|${numberWords(n)})`
  return new RegExp(`\\bquestions?\\s+${word}\\b`, 'i').test(norm(text))
}

export interface CutPart { partNumber: number, from?: number | null, questions?: number }
export interface SuggestedCut { partNumber: number, start: number, end: number, found: boolean }

/**
 * Each part's stretch of a recording found from the spoken announcements: a part starts at the first
 * line after the previous part's start that names it ("Part Two", or its first question), and ends
 * where the next one starts. A part with no announcement is placed by its share of the questions
 * between its neighbours (`found` false), for the teacher to move.
 */
export function cutsFromAnnouncements(cues: readonly Cue[], parts: readonly CutPart[], duration: number): SuggestedCut[] {
  const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber)
  const total = duration || cues.at(-1)?.end || 0
  const starts: (number | null)[] = sorted.map(() => null)
  starts[0] = 0
  let after = 0
  for (let i = 1; i < sorted.length; i++) {
    const p = sorted[i]!
    let hit = -1
    for (let c = after; c < cues.length; c++) {
      if (announcesPart(cues[c]!.text, p.partNumber)) {
        hit = c
        break
      }
    }
    if (hit < 0 && p.from) {
      for (let c = after; c < cues.length; c++) {
        if (announcesQuestion(cues[c]!.text, p.from)) {
          hit = c
          break
        }
      }
    }
    if (hit >= 0) {
      const prevEnd = hit > 0 ? cues[hit - 1]!.end : 0
      starts[i] = Math.max(prevEnd, cues[hit]!.start - 0.5)
      after = hit + 1
    }
  }
  const found = starts.map(x => x != null)
  // Fill parts not announced between the known neighbours, by their share of the questions.
  const weight = (i: number) => Math.max(1, sorted[i]!.questions ?? 1)
  for (let i = 1; i < sorted.length; i++) {
    if (starts[i] != null) continue
    let j = i
    while (j < sorted.length && starts[j] == null) j++
    const lo = starts[i - 1]!
    const hi = j < sorted.length ? starts[j]! : total
    // The span from the known start before to the one after, shared by parts i-1 … j-1.
    const span = hi - lo
    const weights = Array.from({ length: j - i + 1 }, (_, k) => weight(i - 1 + k))
    const sum = weights.reduce((a, b) => a + b, 0)
    let at = lo
    for (let k = 0; k < j - i; k++) {
      at += (span * weights[k]!) / sum
      starts[i + k] = Math.round(at * 10) / 10
    }
  }
  return sorted.map((p, i) => ({
    partNumber: p.partNumber,
    start: Math.round((starts[i] ?? 0) * 10) / 10,
    end: Math.round((i + 1 < sorted.length ? starts[i + 1]! : total) * 10) / 10,
    found: found[i]!
  }))
}

const squash = (s: string) => s.toLowerCase().replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim()

/**
 * The line of the transcript where a quoted piece of evidence is heard: the first cue holding its
 * opening words (a quote can run over two lines). -1 when it is not found.
 */
export function cueOfQuote(cues: readonly Cue[], quote: string | null | undefined): number {
  const words = squash(quote ?? '').split(' ').filter(Boolean)
  if (!words.length) return -1
  const lines = cues.map(c => squash(c.text))
  for (const take of [Math.min(6, words.length), Math.min(3, words.length)]) {
    const probe = words.slice(0, take).join(' ')
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]!.includes(probe)) return i
      // The opening words split over this line and the next.
      if (i + 1 < lines.length && `${lines[i]} ${lines[i + 1]}`.includes(probe) && !lines[i + 1]!.includes(probe)) return i
    }
  }
  return -1
}
