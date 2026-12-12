import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type MistakeItemRow, groupMistakes, inTab, itemStatus, mistakeCounts, nextOpen } from '../shared/utils/mistakes'

const row = (over: Partial<MistakeItemRow>): MistakeItemRow => ({
  itemId: 'i1', number: 1, groupId: 'g1', groupType: 'NOTE_COMPLETION', instruction: null, skill: 'READING', partNumber: 1,
  partTitle: null, exam: 'MULTILEVEL', testTitle: 'Test A', testSlug: 'test-a', attemptId: 'a1', wrongCount: 1,
  lastWrongAt: '2026-12-01T10:00:00Z', lastAnswer: 'x', saved: false, savedAt: null, masteredAt: null, retries: 0, lastRetryAt: null,
  ...over
})

test('a wrong answer is open until mastered after it', () => {
  assert.equal(itemStatus(row({})), 'OPEN')
  assert.equal(itemStatus(row({ masteredAt: '2026-12-02T10:00:00Z' })), 'MASTERED')
  // wrong again in a later test: open again
  assert.equal(itemStatus(row({ masteredAt: '2026-11-30T10:00:00Z' })), 'OPEN')
  assert.equal(itemStatus(row({ lastWrongAt: null, saved: true })), 'SAVED')
})

test('questions fold into their tasks, open ones first, newest first', () => {
  const groups = groupMistakes([
    row({ itemId: 'a', number: 3, groupId: 'g1', lastAnswer: 'foo' }),
    row({ itemId: 'b', number: 1, groupId: 'g1', masteredAt: '2026-12-05T00:00:00Z' }),
    row({ itemId: 'c', number: 7, groupId: 'g2', lastWrongAt: '2026-12-03T00:00:00Z', masteredAt: '2026-12-04T00:00:00Z' }),
    row({ itemId: 'd', number: 9, groupId: 'g3', lastWrongAt: '2026-12-08T00:00:00Z' }),
    row({ itemId: 'e', number: 2, groupId: 'g4', lastWrongAt: null, lastAnswer: null, saved: true, savedAt: '2026-12-09T00:00:00Z', wrongCount: 0 })
  ])
  assert.deepEqual(groups.map(g => g.groupId), ['g3', 'g1', 'g4', 'g2'])
  const g1 = groups.find(g => g.groupId === 'g1')!
  assert.deepEqual(g1.open, [3])
  assert.deepEqual(g1.mastered, [1])
  assert.deepEqual(g1.numbers, [1, 3])
  assert.equal(g1.answers[3], 'foo')
  assert.equal(g1.answers[1], 'x')
  assert.equal(groups.find(g => g.groupId === 'g2')!.status, 'MASTERED')
  assert.equal(groups.find(g => g.groupId === 'g4')!.status, 'SAVED')
})

test('tabs and counts: a saved open task is in both', () => {
  const groups = [{ status: 'OPEN', saved: true }, { status: 'MASTERED', saved: false }, { status: 'SAVED', saved: true }] as const
  assert.equal(inTab(groups[0], 'OPEN'), true)
  assert.equal(inTab(groups[0], 'SAVED'), true)
  assert.deepEqual(mistakeCounts([...groups]), { OPEN: 1, SAVED: 2, MASTERED: 1 })
})

test('the next open task after the current one, wrapping to the first', () => {
  const list = [{ groupId: 'a', status: 'OPEN' }, { groupId: 'b', status: 'MASTERED' }, { groupId: 'c', status: 'OPEN' }] as const
  assert.equal(nextOpen([...list], 'a'), 'c')
  assert.equal(nextOpen([...list], 'c'), 'a')
  assert.equal(nextOpen([...list], 'zzz'), 'a')
  assert.equal(nextOpen([{ groupId: 'a', status: 'OPEN' }], 'a'), null)
})
