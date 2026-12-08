import { test } from 'node:test'
import assert from 'node:assert/strict'
import { announcesPart, cueOfQuote, cuesIn, cutsFromAnnouncements, parseCues, rangeOf } from '../shared/utils/full-recording'

const cue = (start: number, text: string) => ({ start, end: start + 4, text })

test('announcesPart reads digits and words, not "the end of"', () => {
  assert.ok(announcesPart('Now turn to Part Two.', 2))
  assert.ok(announcesPart('SECTION 3. You will hear', 3))
  assert.ok(!announcesPart('That is the end of part two.', 2))
  assert.ok(!announcesPart('Part twenty', 2))
})

test('cutsFromAnnouncements finds each part and shares a missing one', () => {
  const cues = [cue(0, 'Part one. You will hear a woman'), cue(10, 'blah'), cue(100, 'That is the end of part one. Now turn to part two.'),
    cue(110, 'talk'), cue(300, 'blah'), cue(400, 'Part four. You will hear a lecture'), cue(500, 'end')]
  const cuts = cutsFromAnnouncements(cues, [1, 2, 3, 4].map(n => ({ partNumber: n, questions: 10 })), 600)
  assert.deepEqual(cuts.map(c => c.start), [0, 99.5, 249.5, 399.5])
  assert.deepEqual(cuts.map(c => c.end), [99.5, 249.5, 399.5, 600])
  assert.deepEqual(cuts.map(c => c.found), [true, true, false, true])
})

test('cutsFromAnnouncements falls back on the first question', () => {
  const cues = [cue(0, 'Intro'), cue(50, 'Questions eleven to fifteen'), cue(90, 'x')]
  const cuts = cutsFromAnnouncements(cues, [{ partNumber: 1, from: 1 }, { partNumber: 2, from: 11 }], 120)
  assert.equal(cuts[1]!.start, 49.5)
  assert.ok(cuts[1]!.found)
})

test('rangeOf needs a confirmed, ordered range', () => {
  assert.deepEqual(rangeOf({ audioStart: 1, audioEnd: 5, cutStatus: 'CONFIRMED' }), { start: 1, end: 5 })
  assert.equal(rangeOf({ audioStart: 1, audioEnd: 5, cutStatus: 'SUGGESTED' }), null)
  assert.deepEqual(rangeOf({ audioStart: 1, audioEnd: 5, cutStatus: 'SUGGESTED' }, false), { start: 1, end: 5 })
  assert.equal(rangeOf({ audioStart: 5, audioEnd: 5, cutStatus: 'CONFIRMED' }), null)
})

test('cuesIn and cueOfQuote', () => {
  const cues = parseCues('WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nGood morning, Kenvale School.\n\n2\n00:01:00.000 --> 00:01:04.000\nThe fair opens at ten o\'clock\n\n3\n00:01:04.000 --> 00:01:08.000\non Saturday morning.\n')
  assert.equal(cues.length, 3)
  assert.equal(cuesIn(cues, { start: 30, end: 70 }).length, 2)
  assert.equal(cueOfQuote(cues, 'opens at ten o’clock on Saturday'), 1)
  assert.equal(cueOfQuote(cues, 'nothing like this'), -1)
})
