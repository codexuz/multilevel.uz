import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answersFor, ieltsAnswersFor, multilevelCefr, multilevelOverall, multilevelScaled } from '../shared/utils/calculators'
import { scaledScore } from '../server/utils/score'

test('Multilevel: right answers to scaled scores, as the marking reads them', () => {
  assert.equal(multilevelScaled('READING', 17), 51)
  assert.equal(multilevelScaled('LISTENING', 35), 75)
  assert.equal(multilevelScaled('LISTENING', 99), 75)
  assert.equal(multilevelScaled('READING', -2), 0)
  for (let n = 0; n <= 35; n++) assert.equal(multilevelScaled('LISTENING', n), scaledScore('listening', n))
})

test('Multilevel: overall is the rounded mean of four, with CEFR', () => {
  assert.equal(multilevelOverall([51, 51, 52, 52]), 52)
  assert.equal(multilevelOverall([60, 60, null, 60]), null)
  assert.equal(multilevelCefr(64), 'B2')
  assert.equal(multilevelCefr(65), 'C1')
  assert.equal(multilevelCefr(37), 'A2')
})

test('the fewest right answers for a level or band', () => {
  assert.equal(answersFor('READING', 51), 17)
  assert.equal(answersFor('LISTENING', 76), null)
  assert.equal(ieltsAnswersFor('LISTENING', 'ACADEMIC', 7), 30)
  assert.equal(ieltsAnswersFor('READING', 'GENERAL_TRAINING', 7), 34)
  assert.equal(ieltsAnswersFor('READING', 'ACADEMIC', 7), 30)
})
