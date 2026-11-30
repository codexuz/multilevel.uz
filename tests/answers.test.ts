import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  alternativesOf,
  expandKey,
  isAnswerCorrect,
  kindOf,
  markAsSet,
  normaliseAnswer,
  splitKey
} from '../server/utils/answers'

describe('server/utils/answers', () => {
  it('normalises case, punctuation, hyphens, thousands, percentages, times, and number words', () => {
    assert.equal(normaliseAnswer('  Twenty-Five '), '25')
    assert.equal(normaliseAnswer('1,500 people'), '1500 people')
    assert.equal(normaliseAnswer('10 a.m.'), '10am')
    assert.equal(normaliseAnswer('10 am'), '10am')
    assert.equal(normaliseAnswer('25 per cent'), '25%')
    assert.equal(normaliseAnswer('<b>River-bank</b> &amp; Co.'), 'river bank & co')
    assert.equal(normaliseAnswer('3.5'), '3.5')
    assert.equal(normaliseAnswer('7:30'), '7:30')
  })

  it('splits key alternatives by slash while keeping dates and fractions intact', () => {
    assert.deepEqual(splitKey('colour / color'), ['colour', 'color'])
    assert.deepEqual(splitKey('12/05 / May 12'), ['12/05', 'May 12'])
    assert.deepEqual(splitKey('3/4 / 0.75'), ['3/4', '0.75'])
  })

  it('expands optional parenthetical segments up to 4 groups', () => {
    assert.deepEqual(expandKey('(the) river (bank)'), [
      'the river bank',
      'the river ',
      ' river bank',
      ' river '
    ])
    assert.deepEqual(expandKey('plain text'), ['plain text'])
  })

  it('grades TEXT, CHOICE, TFNG, and YNNG questions accurately', () => {
    assert.equal(kindOf('NOTE_COMPLETION'), 'TEXT')
    assert.equal(kindOf('MULTIPLE_CHOICE'), 'CHOICE')
    assert.equal(kindOf('TRUE_FALSE_NOT_GIVEN'), 'TFNG')
    assert.equal(kindOf('YES_NO_NOT_GIVEN'), 'YNNG')

    assert.equal(isAnswerCorrect('NOTE_COMPLETION', '(the) river bank', 'River-Bank'), true)
    assert.equal(isAnswerCorrect('NOTE_COMPLETION', '(the) river bank', 'the river bank'), true)
    assert.equal(isAnswerCorrect('NOTE_COMPLETION', '25 / twenty-five', 'twenty five'), true)
    assert.equal(isAnswerCorrect('NOTE_COMPLETION', '1,500', '1500'), true)
    assert.equal(isAnswerCorrect('NOTE_COMPLETION', 'colour/color', 'COLOR'), true)
    assert.equal(isAnswerCorrect('NOTE_COMPLETION', 'river bank', 'lake shore'), false)
    assert.equal(isAnswerCorrect('NOTE_COMPLETION', 'river bank', '   '), false)
    assert.equal(isAnswerCorrect('NOTE_COMPLETION', '', 'anything'), null)

    assert.equal(isAnswerCorrect('TRUE_FALSE_NOT_GIVEN', 'TRUE', 't'), true)
    assert.equal(isAnswerCorrect('TRUE_FALSE_NOT_GIVEN', 'NOT GIVEN', 'ng'), true)
    assert.equal(isAnswerCorrect('TRUE_FALSE_NOT_GIVEN', 'FALSE', 'true'), false)

    assert.equal(isAnswerCorrect('YES_NO_NOT_GIVEN', 'YES', 'y'), true)
    assert.equal(isAnswerCorrect('YES_NO_NOT_GIVEN', 'NO', 'n'), true)
    assert.equal(isAnswerCorrect('YES_NO_NOT_GIVEN', 'NOT GIVEN', 'notgiven'), true)
  })

  it('marks MULTIPLE_ANSWER sets in any order without double-counting duplicates', () => {
    const unordered = markAsSet([
      { key: 'B/D', answer: 'D' },
      { key: 'B/D', answer: 'B' }
    ])
    assert.deepEqual(unordered, [true, true])

    const duplicate = markAsSet([
      { key: ['B', 'D'], answer: 'B' },
      { key: ['B', 'D'], answer: 'B' }
    ])
    assert.deepEqual(duplicate, [true, false])
  })

  it('extracts alternatives from string or string array keys', () => {
    assert.deepEqual(alternativesOf([' A ', 'B', '']), ['A', 'B'])
    assert.deepEqual(alternativesOf('<p>first / second</p>'), ['first', 'second'])
  })
})
