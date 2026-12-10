import { sameAnswer } from './answer-match'

/**
 * Dictations on Discover (server/utils/dictation.ts): listen and write. Two kinds:
 *
 * - FULL, as in a course's dictation question: each segment of the recording is typed out in full
 *   and marked word by word (diffDictationWords in shared/utils/lms.ts);
 * - GAPS: the script is shown with blanks of one or two words, filled in while listening.
 *
 * A blank is written in a segment's text in square brackets: "I [went] to the [bus stop]."; other
 * spellings that also count follow a bar: "[colour|color]". In FULL mode brackets only give other
 * spellings: the learner may write any of them. Answers are compared forgivingly (shared/utils/answer-match.ts):
 * "20" for "twenty", "didn't" for "did not", "favorite" for "favourite" all count.
 *
 * It is played in one of two ways: segment by segment (each has its own times, or is read by the
 * computer voice on its own), or as one whole recording played through, like an exam's note
 * completion; then segments need no times. A segment may name who speaks ("Boy") and start a new
 * section under a heading ("Conversation 2").
 */
export const DICTATION_MODES = ['FULL', 'GAPS'] as const
export type DictationMode = (typeof DICTATION_MODES)[number]
export const DICTATION_SOURCES = ['TTS', 'FILE', 'YOUTUBE'] as const
export type DictationSource = (typeof DICTATION_SOURCES)[number]
export const DICTATION_PLAYBACKS = ['SEGMENTS', 'WHOLE'] as const
export type DictationPlayback = (typeof DICTATION_PLAYBACKS)[number]

export interface DictationSegment { id: string, start: number, end: number, text: string, speaker?: string, heading?: string }

/** The most words one blank may hold. */
export const GAP_MAX_WORDS = 2
export const DICTATION_MAX_SEGMENTS = 400
export const DICTATION_SEGMENT_MAX = 1500
export const SPEAKER_MAX = 40
export const HEADING_MAX = 120

export const normalizeDictationMode = (v: unknown): DictationMode => (v === 'GAPS' ? 'GAPS' : 'FULL')
export const normalizeDictationSource = (v: unknown): DictationSource => (v === 'FILE' || v === 'YOUTUBE' ? v : 'TTS')
export const normalizeDictationPlayback = (v: unknown): DictationPlayback => (v === 'WHOLE' ? 'WHOLE' : 'SEGMENTS')
/** Whether a segment has its own place in the recording. */
export const segmentTimed = (s: Pick<DictationSegment, 'start' | 'end'>) => s.end > s.start

/** A piece of a segment's text: plain text, or a blank and the answers it accepts. */
export type GapToken = { t: 'space', s: string } | { t: 'word', s: string } | { t: 'gap', s: string }

/** A segment's text as words, spaces and blanks (a blank's `s` is what is inside its brackets). */
export function gapTokens(text: string): GapToken[] {
  const out: GapToken[] = []
  const re = /\[([^[\]]*)\]/g
  let at = 0
  const plain = (s: string) => {
    for (const piece of s.split(/(\s+)/)) {
      if (!piece) continue
      out.push(/^\s+$/.test(piece) ? { t: 'space', s: piece } : { t: 'word', s: piece })
    }
  }
  for (let m = re.exec(text); m; m = re.exec(text)) {
    plain(text.slice(at, m.index))
    const inner = m[1]!.trim()
    if (inner) out.push({ t: 'gap', s: inner })
    else plain(m[0])
    at = m.index + m[0].length
  }
  plain(text.slice(at))
  return out
}

export const gapTokensToText = (tokens: GapToken[]) => tokens.map(k => (k.t === 'gap' ? `[${k.s}]` : k.s)).join('')

/** The spellings a blank accepts, the first being the one shown. */
export const gapAnswers = (inner: string) => inner.split('|').map(a => a.replace(/\s+/g, ' ').trim()).filter(Boolean)
export const wordCount = (s: string) => (s.trim().match(/\S+/g) ?? []).length

/** The text as it is spoken: each blank's first answer in its place. */
export const dictationPlainText = (text: string) =>
  gapTokens(text).map(k => (k.t === 'gap' ? gapAnswers(k.s)[0] ?? '' : k.s)).join('').replace(/\s+/g, ' ').trim()

/**
 * The text a learner's whole sentence is marked against (FULL): where a bracket gives other spellings
 * ("[colour|color]"), the one they wrote counts; with none of them written, the first.
 */
export function dictationTextFor(text: string, given: string) {
  const words = (s: string) => normalizeGapAnswer(s).split(/[^\p{L}\p{N}']+/u).filter(Boolean)
  const typed = new Set(words(given))
  return gapTokens(text).map((k) => {
    if (k.t !== 'gap') return k.s
    const answers = gapAnswers(k.s)
    const hits = answers.map(a => words(a).filter(w => typed.has(w)).length / Math.max(1, words(a).length))
    const best = hits.indexOf(Math.max(...hits))
    return answers[best > 0 && hits[best]! > hits[0]! ? best : 0] ?? ''
  }).join('').replace(/\s+/g, ' ').trim()
}

/** How many blanks a segment's text has. */
export const countGaps = (text: string) => gapTokens(text).filter(k => k.t === 'gap').length

const EDGE = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u

/**
 * Clicking a word of the script in the studio: a word becomes a blank; a word next to a one-word
 * blank joins it (up to GAP_MAX_WORDS); a blank becomes words again. Punctuation stays outside.
 */
export function toggleGap(text: string, index: number): string {
  const tokens = gapTokens(text)
  const tok = tokens[index]
  if (!tok || tok.t === 'space') return text
  if (tok.t === 'gap') {
    tokens.splice(index, 1, ...gapTokens(gapAnswers(tok.s)[0] ?? ''))
    return gapTokensToText(tokens)
  }
  const [, lead = '', core = '', trail = ''] = EDGE.exec(tok.s) ?? []
  if (!core) return text
  const prev = tokens[index - 2]
  const next = tokens[index + 2]
  const joinable = (g: GapToken | undefined) => g?.t === 'gap' && !g.s.includes('|') && wordCount(g.s) < GAP_MAX_WORDS
  if (!lead && tokens[index - 1]?.t === 'space' && joinable(prev)) {
    prev!.s = `${prev!.s} ${core}`
    tokens.splice(index - 1, 2, ...(trail ? [{ t: 'word' as const, s: trail }] : []))
    return gapTokensToText(tokens)
  }
  if (!trail && tokens[index + 1]?.t === 'space' && joinable(next)) {
    next!.s = `${core} ${next!.s}`
    tokens.splice(index, 2, ...(lead ? [{ t: 'word' as const, s: lead }] : []))
    return gapTokensToText(tokens)
  }
  tokens.splice(index, 1, ...[
    ...(lead ? [{ t: 'word' as const, s: lead }] : []),
    { t: 'gap' as const, s: core },
    ...(trail ? [{ t: 'word' as const, s: trail }] : [])
  ])
  return gapTokensToText(tokens)
}

/** An answer as it is compared: case, curly quotes, spaces and the punctuation at its ends do not count. */
export function normalizeGapAnswer(s: string) {
  return s.toLowerCase().replace(/[‘’`]/g, '\'').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
}

export const gapIsRight = (given: string, inner: string) =>
  !!normalizeGapAnswer(given) && gapAnswers(inner).some(a => sameAnswer(given, a))

/** A blank's id: its segment's and its place in it. */
export const gapId = (segmentId: string, n: number) => `${segmentId}.${n}`

/** A text pasted in the studio, cut into sentences (one segment each, for the computer voice). */
export function splitSentences(text: string): string[] {
  return text.replace(/\r/g, '').split(/\n\s*\n|(?<=[.!?…])["”’)]?\s+(?=["“‘(]?[A-Z0-9[])/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

/** Whether it can be played: some text to write, and for GAPS at least one blank. */
export function dictationReady(mode: DictationMode, segments: readonly DictationSegment[]) {
  const withText = segments.filter(s => s.text.trim())
  if (!withText.length) return false
  return mode === 'FULL' || withText.some(s => countGaps(s.text) > 0)
}

/** How much there is to do: segments to write (FULL) or blanks to fill (GAPS). */
export const dictationItemCount = (mode: DictationMode, segments: readonly DictationSegment[]) =>
  mode === 'GAPS' ? segments.reduce((n, s) => n + countGaps(s.text), 0) : segments.filter(s => s.text.trim()).length
