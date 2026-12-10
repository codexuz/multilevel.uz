import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  countGaps, dictationItemCount, dictationPlainText, dictationReady, dictationTextFor, gapAnswers, gapIsRight, gapTokens, gapTokensToText,
  splitSentences, toggleGap
} from '../shared/utils/dictation'
import { markDictation } from '../server/utils/dictation'
import { sameAnswer } from '../shared/utils/answer-match'
import { parseWorksheet } from '../shared/utils/dictation-import'

describe('shared/utils/dictation (blanks in a script)', () => {
  it('reads blanks, their answers and the spoken text', () => {
    const text = 'I [went] to the [bus stop], then [colour|color] class.'
    assert.equal(countGaps(text), 3)
    assert.deepEqual(gapAnswers('colour|color'), ['colour', 'color'])
    assert.equal(dictationPlainText(text), 'I went to the bus stop, then colour class.')
    assert.equal(gapTokensToText(gapTokens(text)), text)
    // Empty brackets are just text.
    assert.equal(countGaps('a [] b'), 0)
  })

  it('toggles a word into a blank, joins a neighbour, and back', () => {
    const base = 'We met at the bus stop.'
    const words = (s: string) => gapTokens(s).map((k, i) => ({ k, i })).filter(x => x.k.t !== 'space')
    const at = (s: string, w: string) => words(s).find(x => x.k.s.replace(/[[\].]/g, '') === w || x.k.s === w)!.i
    let s = toggleGap(base, at(base, 'bus'))
    assert.equal(s, 'We met at the [bus] stop.')
    // "stop." joins the one-word blank before it; the full stop stays outside.
    s = toggleGap(s, at(s, 'stop'))
    assert.equal(s, 'We met at the [bus stop].')
    // A third word does not join a two-word blank: it becomes a blank of its own.
    s = toggleGap(s, at(s, 'the'))
    assert.equal(s, 'We met at [the] [bus stop].')
    // Clicking a blank brings its words back.
    s = toggleGap(s, gapTokens(s).findIndex(k => k.t === 'gap' && k.s === 'bus stop'))
    assert.equal(s, 'We met at [the] bus stop.')
    // Punctuation only: nothing to blank.
    assert.equal(toggleGap('Yes — no', 2), 'Yes — no')
  })

  it('marks blanks without minding case, curly quotes or end punctuation', () => {
    assert.ok(gapIsRight('Bus  Stop', 'bus stop'))
    assert.ok(gapIsRight('don’t', 'don\'t'))
    assert.ok(gapIsRight('color.', 'colour|color'))
    assert.ok(!gapIsRight('', 'x'))
    assert.ok(!gapIsRight('buss stop', 'bus stop'))
  })

  it('marks a whole sentence against the spelling the learner chose', () => {
    const text = 'My [favourite|favorite] [colour|color] is grey.'
    assert.equal(dictationTextFor(text, 'my favorite color is grey'), 'My favorite color is grey.')
    assert.equal(dictationTextFor(text, 'my favourite colour is grey'), 'My favourite colour is grey.')
    // Neither written: the first.
    assert.equal(dictationTextFor(text, 'my best hue'), 'My favourite colour is grey.')
    assert.equal(dictationTextFor('Use [OK|okay] here.', 'use okay here'), 'Use okay here.')
  })

  it('splits a pasted text into sentences', () => {
    assert.deepEqual(splitSentences('The museum opens at nine. Tickets cost £5!  Is it far? "Yes," she said.'), [
      'The museum opens at nine.', 'Tickets cost £5!', 'Is it far?', '"Yes," she said.'
    ])
    assert.deepEqual(splitSentences('Mr. smith came.\n\nNew line'), ['Mr. smith came.', 'New line'])
  })

  it('knows when a dictation is ready and how much is in it', () => {
    const segs = [{ id: 'a', start: 0, end: 2, text: 'I [went] home.' }, { id: 'b', start: 2, end: 4, text: 'It [was] [late].' }, { id: 'c', start: 4, end: 5, text: ' ' }]
    assert.equal(dictationItemCount('FULL', segs), 2)
    assert.equal(dictationItemCount('GAPS', segs), 3)
    assert.ok(dictationReady('GAPS', segs))
    assert.ok(!dictationReady('GAPS', [{ id: 'a', start: 0, end: 1, text: 'No blanks' }]))
    assert.ok(dictationReady('FULL', [{ id: 'a', start: 0, end: 1, text: 'No blanks' }]))
    assert.ok(!dictationReady('FULL', []))
  })
})

describe('markDictation', () => {
  const segs = [{ id: 'a', start: 0, end: 2, text: 'I [went] to the [bus stop].' }, { id: 'b', start: 2, end: 4, text: 'It was [late].' }]

  it('marks each blank (GAPS)', () => {
    const r = markDictation('GAPS', segs, { 'a.0': 'Went', 'a.1': 'bus', 'b.0': 'late' })
    assert.equal(r.percent, 67)
    assert.deepEqual(r.gaps!['a.1'], { given: 'bus', answer: 'bus stop', right: false })
    assert.equal(r.gaps!['b.0']!.right, true)
  })

  it('marks each segment word by word (FULL)', () => {
    const r = markDictation('FULL', segs, { a: 'i went to the bus stop', b: 'It was' })
    assert.equal(r.segments!.a!.exact, true)
    assert.equal(r.segments!.a!.expected, 'I went to the bus stop.')
    assert.equal(r.segments!.b!.exact, false)
    assert.equal(r.segments!.b!.diff.find(d => d.status === 'missing')!.word, 'late')
    // (1 + 2/3) / 2
    assert.equal(r.percent, 83)
    assert.equal(markDictation('FULL', segs, {}).percent, 0)
  })

  it('accepts any of the spellings in brackets (FULL)', () => {
    const r = markDictation('FULL', [{ id: 'a', start: 0, end: 1, text: 'My [colour|color] is grey.' }], { a: 'My color is grey.' })
    assert.equal(r.segments!.a!.exact, true)
    assert.equal(r.percent, 100)
  })
})

describe('shared/utils/answer-match (forgiving answers)', () => {
  it('accepts numbers, contractions, word splits and British or American spelling', () => {
    for (const [given, answer] of [
      ['20', 'twenty'], ['twenty-one', '21'], ['twenty one', '21'], ['a hundred', '100'], ['5 or 6', 'five or six'],
      ['did not', 'didn’t'], ['cannot', 'can’t'], ['I would', 'I’d'], ['it has', 'it’s'],
      ['guidebook', 'guide book'], ['guide-book', 'guide book'], ['favorite', 'favourite'], ['tyre', 'tire'],
      ['organized', 'organised'], ['Colours', 'colors'], ['Underground', 'underground']
    ]) assert.ok(sameAnswer(given!, answer!), `${given} = ${answer}`)
    for (const [given, answer] of [['four', 'for'], ['did', 'didn’t'], ['21', 'twenty'], ['their', 'there']]) {
      assert.ok(!sameAnswer(given!, answer!), `${given} != ${answer}`)
    }
  })

  it('marks blanks and whole sentences with it', () => {
    assert.ok(gapIsRight('20', '[20]'.slice(1, -1)))
    assert.ok(gapIsRight('favorite', 'favourite'))
    const full = markDictation('FULL', [{ id: 'a', start: 0, end: 0, text: 'I didn’t see twenty cars.' }], { a: 'I did not see 20 cars' })
    assert.equal(full.percent, 100)
  })
})

describe('shared/utils/dictation-import (worksheets)', () => {
  const sheet = `PET (B1) · Listening Dictation Exercise
Name: ____________

Part 1 Audio: Part 1.mp3
1.
Boy: What are you bringing for the (1) ___________?
Girl: My mum bought some soft (2) ___________ for us, but (3) _______________ Ellie had

already said so. Oh, and
Mr Havelock (4) __________ us some maths.
PET (B1) · Test 01 Dictation Exercise
Page 1 of 2
2.
Girl: How many? (5) ____ (6) ____ .
Part 2 Audio: Part 2.mp3
Hi everyone. It was (1) ______ in a city.
PET (B1) · Test 01 Dictation Exercise
Page 2 of 2
PET (B1) · Test 01 Dictation Exercise
Answer Key
Part 1 (6 answers)
1. picnic 2. drinks 3. apparently
4. set 5. five or six 6. guide book / guidebook
Part 2 (1 answers)
1. set`

  it('reads parts, speakers, sections and blanks with their answers', () => {
    const r = parseWorksheet(sheet)
    assert.equal(r.parts.length, 2)
    const [p1, p2] = r.parts
    assert.equal(p1!.blanks, 6)
    assert.deepEqual(p1!.missing, [])
    assert.deepEqual(p1!.segments.map(s => s.speaker ?? null), ['Boy', 'Girl', 'Girl'])
    assert.equal(p1!.segments[0]!.heading, '1')
    assert.equal(p1!.segments[0]!.text, 'What are you bringing for the [picnic]?')
    assert.equal(p1!.segments[1]!.text, 'My mum bought some soft [drinks] for us, but [apparently] Ellie had already said so. Oh, and Mr Havelock [set] us some maths.')
    assert.equal(p1!.segments[2]!.text, 'How many? [five or six] [guide book|guidebook].')
    assert.equal(p2!.segments[0]!.text, 'Hi everyone. It was [set] in a city.')
  })

  it('takes a separate key, numbers that start again, and says what is missing', () => {
    const r = parseWorksheet('Boy: a (1) ___ b (2) ___.\nGirl: c (1) ___ d (3) ___.', '1) x\n2) y\n1) z')
    assert.equal(r.parts.length, 2)
    assert.equal(r.parts[0]!.segments[0]!.text, 'a [x] b [y].')
    assert.deepEqual(r.parts[1]!.missing, [3])
    assert.match(r.parts[1]!.segments[0]!.text, /c \[z\] d \(3\) ___\./)
  })

  it('takes a plain script, cut into sentences when asked', () => {
    const r = parseWorksheet('One sentence here. Another one there!\n\nA new paragraph.', '', { bySentence: true })
    assert.deepEqual(r.parts[0]!.segments.map(s => s.text), ['One sentence here.', 'Another one there!', 'A new paragraph.'])
    assert.equal(r.parts[0]!.blanks, 0)
  })
})
