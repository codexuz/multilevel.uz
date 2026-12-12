/**
 * The AI tutor (server/utils/tutor.ts): a chat about IELTS and the Multilevel exam, a question
 * from the mistakes notebook explained, or a quiz on a topic. Shared here: the daily allowance and
 * the small, safe markdown its answers are drawn with.
 */

/** Messages a day (Tashkent time): AI_TUTOR_PER_DAY for everyone, five times that with Premium. */
export function tutorAllowance(perDay: number, premium: boolean) {
  return Math.max(0, Math.floor(perDay)) * (premium ? 5 : 1)
}

/** A chat's title from its first message. */
export function tutorTitle(text: string) {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > 60 ? `${one.slice(0, 57).trimEnd()}…` : one || 'New chat'
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function inline(s: string) {
  return escape(s)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
}

/**
 * The tutor's markdown as HTML: paragraphs, line breaks, **bold**, *italic*, `code`, "- " and
 * "1. " lists, "#"–"###" headings and "> " quotes. Everything else is escaped text, so what the
 * model writes can never become markup of its own.
 */
export function tutorMarkdown(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  let para: string[] = []
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`)
    para = []
  }
  const closeList = () => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    const quote = /^>\s?(.*)$/.exec(line)
    if (!line.trim()) {
      flushPara()
      closeList()
    } else if (bullet || numbered) {
      flushPara()
      const kind = bullet ? 'ul' : 'ol'
      if (list !== kind) {
        closeList()
        out.push(`<${kind}>`)
        list = kind
      }
      out.push(`<li>${inline((bullet ?? numbered)![1]!)}</li>`)
    } else if (heading) {
      flushPara()
      closeList()
      out.push(`<h4>${inline(heading[2]!)}</h4>`)
    } else if (quote) {
      flushPara()
      closeList()
      out.push(`<blockquote>${inline(quote[1]!)}</blockquote>`)
    } else {
      closeList()
      para.push(line)
    }
  }
  flushPara()
  closeList()
  return out.join('')
}

/** Ready-made openers on the tutor's empty screen (their text is in the page's language). */
export const TUTOR_STARTERS = ['plan', 'quiz', 'writing', 'speaking', 'tfng', 'vocab'] as const
export type TutorStarter = (typeof TUTOR_STARTERS)[number]
