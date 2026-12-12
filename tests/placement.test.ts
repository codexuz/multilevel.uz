import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLACEMENT, PLACEMENT_LEVELS, placementLevel } from '../shared/utils/placement'

const all = PLACEMENT.map(q => q.answer)
const wrong = (q: { answer: number }) => (q.answer + 1) % 4
const upTo = (n: number) => PLACEMENT.map((q, i) => (i < n ? q.answer : null))

test('ten questions, two a level, in order, answers in range', () => {
  assert.equal(PLACEMENT.length, 10)
  for (const l of PLACEMENT_LEVELS) assert.equal(PLACEMENT.filter(q => q.level === l).length, 2)
  assert.deepEqual(PLACEMENT.map(q => q.level), [...PLACEMENT_LEVELS].flatMap(l => [l, l]))
  for (const q of PLACEMENT) assert.ok(q.answer >= 0 && q.answer < 4 && new Set(q.options).size === 4)
})

test('levels from the score', () => {
  assert.equal(placementLevel(all), 'C1')
  assert.equal(placementLevel([]), 'A1')
  assert.equal(placementLevel(PLACEMENT.map(() => null)), 'A1')
  assert.equal(placementLevel(upTo(2)), 'A1')
  assert.equal(placementLevel(upTo(4)), 'A2')
  assert.equal(placementLevel(upTo(6)), 'B1')
  assert.equal(placementLevel(upTo(8)), 'B2')
  assert.equal(placementLevel(upTo(9)), 'C1')
})

test('lucky guesses above a level with both wrong do not count', () => {
  // A1 right, A2 both wrong, the rest right: eight right, but no higher than A1.
  const a = PLACEMENT.map((q, i) => (q.level === 'A2' ? wrong(q) : all[i]!))
  assert.equal(placementLevel(a), 'A1')
  // One right at each level is half the check: B1.
  const b = PLACEMENT.map((q, i) => (i % 2 ? wrong(q) : q.answer))
  assert.equal(placementLevel(b), 'B1')
})
