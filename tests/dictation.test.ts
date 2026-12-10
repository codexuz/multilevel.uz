import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  countGaps, dictationItemCount, dictationPlainText, dictationReady, dictationTextFor, gapAnswers, gapIsRight, gapTokens, gapTokensToText,
  splitSentences, toggleGap
} from '../shared/utils/dictation'
import { markDictation } from '../server/utils/dictation'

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
