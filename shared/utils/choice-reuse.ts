/**
 * Whether one choice (a letter, a heading, a word from the box) may answer more than one question
 * of a matching or drag-and-drop task. When it may not, a choice placed in one gap leaves the list
 * (as on the computer-delivered IELTS), and placing it in another gap moves it there.
 *
 * Used for Listening tasks (Reading keeps its own behaviour in the components). In order:
 * 1. the test's own setting (`content.reuse`);
 * 2. the instruction: "only once" → no; "You may use any letter more than once" → yes;
 * 3. fewer choices than questions → yes (some must repeat);
 * 4. otherwise each choice once ("Choose FIVE answers from the box", with spare letters).
 */
const SAYS_REUSE = [
  /more than once/i,
  /(?:any|each)\s+(?:letter|option|answer|word|choice)s?\s+(?:can|may)\s+be\s+used\s+(?:again|twice|several|more)/i,
  /\bused\s+(?:twice|again|several times)/i,
  // Uzbek / Russian instructions
  /bir\s*martadan\s+ko['‘’`ʻ]?p/i,
  /bir\s+necha\s+marta/i,
  /qayta\s+ishlatish\s+mumkin/i,
  /(?:более|больше)\s+одного\s+раза/i,
  /несколько\s+раз/i
]
const SAYS_ONCE = [/\bonly once\b/i, /\bonce only\b/i, /faqat\s+bir\s+marta/i, /только\s+один\s+раз/i]

const plain = (html?: string | null) => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')

export function choicesReusable(o: {
  /** The test's own setting, when it has one. */
  reuse?: boolean | null
  type?: string | null
  skill?: string | null
  instruction?: string | null
  optionCount: number
  questionCount: number
}): boolean {
  if (typeof o.reuse === 'boolean') return o.reuse
  const text = plain(o.instruction)
  if (SAYS_ONCE.some(r => r.test(text))) return false
  if (SAYS_REUSE.some(r => r.test(text))) return true
  return o.optionCount > 0 && o.optionCount < o.questionCount
}
