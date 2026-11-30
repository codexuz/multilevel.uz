import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { alternativesOf, expandKey, normaliseAnswer } from '../server/utils/answers'
import { diffDictationWords, opaqueKey, parseGapNumbers, shuffleDeterministic } from '../shared/utils/lms'

// Nitro auto-imports used by server/utils/lms-grading.ts
Object.assign(globalThis, { alternativesOf, expandKey, normaliseAnswer, diffDictationWords, opaqueKey, parseGapNumbers, shuffleDeterministic })
const { gradeLmsQuestion, sanitizeQuestionForStudent } = await import('../server/utils/lms-grading')

const base = { prompt: 'Q', context: null, audioRef: null, imageRef: null, acceptedAnswers: [], explanation: null, points: 4 }

describe('server/utils/lms-grading: MATCHING', () => {
  const q = {
    ...base,
    id: 'q-match',
    type: 'MATCHING',
    config: { pairs: [
      { id: 'p1', left: { text: 'cat' }, right: { text: 'mushuk', imageRef: 'https://cdn/cat.png' } },
      { id: 'p2', left: { text: 'dog' }, right: { text: 'it' } },
      { id: 'p3', left: { text: 'bird' }, right: { text: 'qush', audioRef: 'https://cdn/bird.mp3' } },
      { id: 'p4', left: { text: 'fish' }, right: { text: 'baliq' } }
    ] }
  }

  it('does not give the pairs away to students', () => {
    const s = sanitizeQuestionForStudent(q)
    assert.equal(s.config.pairs, undefined)
    assert.equal(s.config.matchLeft!.length, 4)
    assert.equal(s.config.matchRight!.length, 4)
    const leftIds = new Set(s.config.matchLeft!.map(l => l.id))
    for (const r of s.config.matchRight!) assert.ok(!leftIds.has(r.id), 'a right key must not equal a left id')
    // Media travels with each side.
    assert.ok(s.config.matchRight!.some(r => r.imageRef === 'https://cdn/cat.png'))
  })

  it('gives credit pair by pair', () => {
    const all = Object.fromEntries(q.config.pairs.map(p => [p.id, opaqueKey(q.id, p.id)]))
    assert.deepEqual([gradeLmsQuestion(q, all).earned, gradeLmsQuestion(q, all).isCorrect], [4, true])
    const half = { p1: all.p1, p2: all.p2, p3: all.p4, p4: all.p3 }
    const g = gradeLmsQuestion(q, half)
    assert.equal(g.earned, 2)
    assert.equal(g.isCorrect, false)
    assert.equal(g.matches!.p3!.correct, false)
    assert.equal(gradeLmsQuestion(q, null).earned, 0)
  })
})

describe('server/utils/lms-grading: CATEGORIZE', () => {
  const q = {
    ...base,
    id: 'q-sort',
    type: 'CATEGORIZE',
    points: 3,
    config: {
      categories: [{ id: 'c', label: 'Countable' }, { id: 'u', label: 'Uncountable' }],
      sortItems: [{ id: 'i1', text: 'apple', category: 'c' }, { id: 'i2', text: 'water', category: 'u' }, { id: 'i3', text: 'advice', category: 'u' }]
    }
  }

  it('hides each card\'s group from students', () => {
    const s = sanitizeQuestionForStudent(q)
    assert.equal(s.config.sortItems!.length, 3)
    assert.ok(s.config.sortItems!.every(it => it.category === undefined))
  })

  it('marks each card', () => {
    assert.equal(gradeLmsQuestion(q, { i1: 'c', i2: 'u', i3: 'u' }).isCorrect, true)
    const g = gradeLmsQuestion(q, { i1: 'c', i2: 'c' })
    assert.equal(g.earned, 1)
    assert.deepEqual(g.matches!.i3, { given: null, correct: false })
  })
})

describe('server/utils/lms-grading: SPEAKING and media choices', () => {
  it('keeps a spoken answer for marking afterwards', () => {
    const q = { ...base, id: 'q-say', type: 'SPEAKING', config: { speakingMode: 'READ_ALOUD', targetText: 'I live in Tashkent.' } }
    const g = gradeLmsQuestion(q, { audioUrl: 'https://s3/recordings/u1/a.webm', durationSeconds: 4.4 })
    assert.equal(g.earned, 0)
    assert.equal(g.review!.status, 'PENDING')
    assert.deepEqual(g.spoken, { audioUrl: 'https://s3/recordings/u1/a.webm', durationSeconds: 4 })
  })

  it('grades a single choice whose options are pictures', () => {
    const q = {
      ...base,
      id: 'q-pic',
      type: 'SINGLE_CHOICE',
      acceptedAnswers: ['B'],
      config: { options: [{ key: 'A', text: '', imageRef: 'https://cdn/a.png' }, { key: 'B', text: 'Apple', imageRef: 'https://cdn/b.png' }] }
    }
    assert.equal(gradeLmsQuestion(q, 'B').isCorrect, true)
    assert.equal(sanitizeQuestionForStudent(q).config.options![1]!.imageRef, 'https://cdn/b.png')
  })
})
