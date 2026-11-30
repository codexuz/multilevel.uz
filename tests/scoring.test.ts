import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cefrLevel, scaledScore, sectionScore } from '../server/utils/score'
import {
  bandCefr,
  examOfModule,
  isBand,
  overallBand,
  partNumbersOf,
  rawToBand,
  roundToHalfBand
} from '../shared/utils/exams'
import { SPEAKING_WEIGHTS } from '../shared/utils/speaking'

// Provide Nitro auto-imported shared symbols for server/utils/speaking-score.ts
Object.assign(globalThis, { SPEAKING_WEIGHTS, roundToHalfBand })

const {
  ieltsPartBands,
  lengthCap,
  outOfFive,
  scorePart,
  speakingScore
} = await import('../server/utils/speaking-score')

describe('server/utils/score (Multilevel objective scoring)', () => {
  it('converts Listening and Reading raw counts to 0-75 scaled scores and clamps bounds', () => {
    assert.equal(scaledScore('listening', 0), 0)
    assert.equal(scaledScore('listening', 8), 38)
    assert.equal(scaledScore('listening', 17), 51)
    assert.equal(scaledScore('listening', 26), 65)
    assert.equal(scaledScore('listening', 35), 75)
    assert.equal(scaledScore('listening', 42), 75)
    assert.equal(scaledScore('listening', -3), 0)

    assert.equal(scaledScore('reading', 0), 0)
    assert.equal(scaledScore('reading', 8), 38)
    assert.equal(scaledScore('reading', 17), 51)
    assert.equal(scaledScore('reading', 26), 65)
    assert.equal(scaledScore('reading', 35), 75)
  })

  it('maps scaled scores to official CEFR bands', () => {
    assert.equal(cefrLevel(0), 'A2')
    assert.equal(cefrLevel(37), 'A2')
    assert.equal(cefrLevel(38), 'B1')
    assert.equal(cefrLevel(50), 'B1')
    assert.equal(cefrLevel(51), 'B2')
    assert.equal(cefrLevel(64), 'B2')
    assert.equal(cefrLevel(65), 'C1')
    assert.equal(cefrLevel(75), 'C1')
  })

  it('uses custom 36-element section scale when provided', () => {
    const customScale = Array.from({ length: 36 }, (_, i) => i * 2)
    assert.equal(sectionScore('reading', 10, { scale: customScale }), 20)
    assert.equal(sectionScore('reading', 10, { scale: [1, 2, 3] }), 41)
  })
})

describe('shared/utils/exams (IELTS bands & format rules)', () => {
  it('detects exam from module and returns expected section parts', () => {
    assert.equal(examOfModule('ACADEMIC'), 'IELTS')
    assert.equal(examOfModule('GENERAL_TRAINING'), 'IELTS')
    assert.equal(examOfModule('MULTILEVEL'), 'MULTILEVEL')
    assert.deepEqual(partNumbersOf('MULTILEVEL', 'LISTENING'), [1, 2, 3, 4, 5, 6])
    assert.deepEqual(partNumbersOf('IELTS', 'LISTENING'), [1, 2, 3, 4])
  })

  it('converts raw Listening and Reading scores to IELTS bands', () => {
    assert.equal(rawToBand('LISTENING', 'ACADEMIC', 39), 9)
    assert.equal(rawToBand('LISTENING', 'ACADEMIC', 30), 7)
    assert.equal(rawToBand('READING', 'ACADEMIC', 30), 7)
    assert.equal(rawToBand('READING', 'GENERAL_TRAINING', 30), 6)
    // Partial paper (10/10) scales to 40/40 -> band 9
    assert.equal(rawToBand('LISTENING', 'ACADEMIC', 10, 10), 9)
  })

  it('rounds half bands and computes overall IELTS band and CEFR', () => {
    assert.equal(roundToHalfBand(6.1), 6)
    assert.equal(roundToHalfBand(6.25), 6.5)
    assert.equal(roundToHalfBand(6.75), 7)
    assert.equal(overallBand([6.5, 6.5, 6.0, 6.0]), 6.5)
    assert.equal(overallBand([6.5, 6.5, 6.0, null]), null)
    assert.equal(isBand(6.5), true)
    assert.equal(isBand(6.3), false)
    assert.equal(bandCefr(8.5), 'C2')
    assert.equal(bandCefr(7.0), 'C1')
    assert.equal(bandCefr(5.5), 'B2')
    assert.equal(bandCefr(4.0), 'B1')
    assert.equal(bandCefr(3.5), 'A2')
  })
})

describe('server/utils/speaking-score', () => {
  it('caps fluency and taskAchievement on under-length speaking responses', () => {
    assert.equal(lengthCap(0, 60), 'none')
    assert.equal(lengthCap(10, 60), 'A1')
    assert.equal(lengthCap(40, 60), 'B1')
    assert.equal(lengthCap(80, 60), 'C2')

    const capped = scorePart(
      { fluency: 'C1', vocabulary: 'C1', grammar: 'C1', pronunciation: 'C1', taskAchievement: 'C1' },
      10,
      60
    )
    assert.equal(capped.labels.fluency, 'A1')
    assert.equal(capped.labels.taskAchievement, 'A1')
    assert.equal(capped.labels.vocabulary, 'C1')
  })

  it('computes weighted Multilevel speaking score and IELTS part bands', () => {
    const fullB2 = scorePart(
      { fluency: 'B2', vocabulary: 'B2', grammar: 'B2', pronunciation: 'B2', taskAchievement: 'B2' },
      100,
      60
    )
    assert.equal(fullB2.points, 58)
    assert.equal(
      speakingScore([
        { partNumber: 1, points: 58 },
        { partNumber: 2, points: 58 },
        { partNumber: 3, points: 58 },
        { partNumber: 4, points: 58 }
      ]),
      58
    )
    assert.equal(outOfFive('B2'), 4)
    const ielts = ieltsPartBands(fullB2.labels)
    assert.equal(ielts.band, 6)
  })
})
