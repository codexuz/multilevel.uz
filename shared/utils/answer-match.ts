/**
 * Forgiving comparison of written answers (dictations, shared/utils/dictation.ts). What a learner
 * writes counts when it means the same as the answer though it is written differently:
 *
 * - case, curly quotes, spaces and the punctuation at the ends;
 * - numbers as digits or words: "20" = "twenty", "21" = "twenty-one";
 * - contractions and their full forms: "didn't" = "did not", "can't" = "cannot";
 * - one word, two words or a hyphen: "guide book" = "guidebook" = "guide-book";
 * - British and American spelling: "favourite" = "favorite", "tyre" = "tire", "organise" = "organize".
 */

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** A number word, or two joined by a space or a hyphen ("twenty one"), as digits. */
const NUMBER_WORDS = new Map<string, string>()
ONES.forEach((w, i) => NUMBER_WORDS.set(w, String(i)))
TENS.forEach((w, i) => {
  if (!w) return
  NUMBER_WORDS.set(w, String(i * 10))
  for (let j = 1; j < 10; j++) NUMBER_WORDS.set(`${w}-${ONES[j]}`, String(i * 10 + j))
})
NUMBER_WORDS.set('hundred', '100')
NUMBER_WORDS.set('a-hundred', '100')
NUMBER_WORDS.set('one-hundred', '100')
const TWO_WORD_NUMBER = new RegExp(`\\b(?:(?:a|one) hundred|(?:${TENS.filter(Boolean).join('|')}) (?:${ONES.slice(1, 10).join('|')}))\\b`, 'g')
const joinNumber = (s: string) => s.replace(TWO_WORD_NUMBER, m => m.replace(' ', '-'))

/** British spellings and the American ones they are written as here (both directions count). */
const UK_US: Record<string, string> = {
  colour: 'color', favourite: 'favorite', flavour: 'flavor', honour: 'honor', humour: 'humor', labour: 'labor',
  neighbour: 'neighbor', neighbourhood: 'neighborhood', behaviour: 'behavior', harbour: 'harbor', rumour: 'rumor',
  vapour: 'vapor', odour: 'odor', armour: 'armor', parlour: 'parlor', savoury: 'savory', endeavour: 'endeavor',
  favour: 'favor', savour: 'savor', centre: 'center', theatre: 'theater', metre: 'meter', litre: 'liter', fibre: 'fiber', kilometre: 'kilometer',
  centimetre: 'centimeter', millimetre: 'millimeter', tyre: 'tire', grey: 'gray', programme: 'program',
  catalogue: 'catalog', dialogue: 'dialog', analogue: 'analog', travelled: 'traveled', travelling: 'traveling',
  traveller: 'traveler', cancelled: 'canceled', cancelling: 'canceling', labelled: 'labeled', modelling: 'modeling',
  jewellery: 'jewelry', defence: 'defense', licence: 'license', offence: 'offense', pretence: 'pretense',
  pyjamas: 'pajamas', cheque: 'check', aluminium: 'aluminum', plough: 'plow', mould: 'mold', moustache: 'mustache',
  sceptical: 'skeptical', storey: 'story', enrol: 'enroll', fulfil: 'fulfill', skilful: 'skillful', practise: 'practice',
  analyse: 'analyze', paralyse: 'paralyze', mum: 'mom', aeroplane: 'airplane', doughnut: 'donut', ageing: 'aging',
  manoeuvre: 'maneuver', judgement: 'judgment', axe: 'ax', cosy: 'cozy', draught: 'draft', kerb: 'curb'
}
/** Endings a British spelling may carry and still be matched: "colours", "favourites", "centres". */
const UK_ENDINGS = ['', 's', 'es', 'ed', 'ing', 'ful', 'ite', 'ites', 'ly', 'able', 'r', 'rs', 'd']

/** -ise words also written -ize ("organise", "realised", "organisation"). */
const ISE = /^(organ|real|recogn|apolog|special|memor|summar|critic|emphas|categor|priorit|minim|maxim|optim|standard|modern|civil|normal|visual|final|famil|social|character|author|util|capital|global|personal|sympath|harmon|custom|fantas|sterl|stabil|subsid|patron|colon|item|agon|central|local|legal|natural|neutral|energ)is(e|es|ed|ing|er|ers|ation|ations)$/

export function canonicalWord(w: string): string {
  if (/^\d+$/.test(w)) return String(Number(w))
  const number = NUMBER_WORDS.get(w)
  if (number) return number
  if (UK_US[w]) return UK_US[w]
  for (const end of UK_ENDINGS) {
    if (end && w.endsWith(end)) {
      const stem = w.slice(0, -end.length)
      if (UK_US[stem]) return UK_US[stem] + end
    }
  }
  const ise = ISE.exec(w)
  if (ise) return `${ise[1]}iz${ise[2]}`
  return w
}

const IS_OR_HAS = /\b(it|he|she|that|what|there|where|who|here|how|when|why)'s\b/g

/**
 * The ways a text may be read once its contractions are written out: "I'd" may be "I would" or
 * "I had", "it's" "it is" or "it has". The first is the most usual.
 */
export function expandContractions(s: string): string[] {
  const base = s.replace(/[‘’`´]/g, '\'')
    .replace(/\bcan't\b/g, 'can not').replace(/\bcannot\b/g, 'can not').replace(/\bwon't\b/g, 'will not')
    .replace(/\bshan't\b/g, 'shall not').replace(/\bain't\b/g, 'is not').replace(/\blet's\b/g, 'let us')
    .replace(/n't\b/g, ' not').replace(/'re\b/g, ' are').replace(/'ve\b/g, ' have').replace(/'ll\b/g, ' will').replace(/\bi'm\b/g, 'i am')
  const variants = new Set<string>()
  for (const d of ['would', 'had']) {
    for (const s2 of ['is', 'has']) variants.add(base.replace(/'d\b/g, ` ${d}`).replace(IS_OR_HAS, `$1 ${s2}`))
  }
  return [...variants]
}

/** What an answer is compared as: lower case, contractions written out, numbers as digits, US spelling, no spaces or hyphens. */
function forms(s: string): string[] {
  const clean = s.toLowerCase().replace(/[‘’`´]/g, '\'').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  if (!clean) return []
  return expandContractions(clean).map(v => joinNumber(v)
    .split(/[\s]+/)
    .map(w => w.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, ''))
    .map(canonicalWord)
    .join('')
    .replace(/[-'.,]/g, ''))
}

/** Whether what was written means the same as an answer. */
export function sameAnswer(given: string, answer: string) {
  const a = forms(answer)
  return forms(given).some(g => a.includes(g))
}

/**
 * A text prepared for marking word by word (diffDictationWords): quotes straightened and
 * contractions written out, as is done to the expected text, so "didn't" and "did not" match.
 */
export const prepareForDiff = (s: string) => joinNumber(expandContractions(s.toLowerCase())[0]!)

/** Whether two words of a text being marked word by word are the same (numbers, spelling). */
export const sameWord = (a: string, b: string) => a === b || canonicalWord(a.replace(/'/g, '')) === canonicalWord(b.replace(/'/g, ''))
