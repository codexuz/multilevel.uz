import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tashkentDayStart } from '../server/utils/words'

// server/utils/xp.ts uses tashkentDayStart as a Nitro auto-import; provide it before loading.
;

(globalThis as any).tashkentDayStart = tashkentDayStart
const { tashkentWeekStart } = await import('../server/utils/xp')

const iso = (d: Date) => d.toISOString()

test('this week starts on Monday 00:00 Tashkent (Sunday 19:00 UTC)', () => {
  // Wednesday 2026-12-09 10:00 Tashkent
  assert.equal(iso(tashkentWeekStart(new Date('2026-12-09T05:00:00Z'))), '2026-12-06T19:00:00.000Z')
  // Monday 00:30 Tashkent is already the new week
  assert.equal(iso(tashkentWeekStart(new Date('2026-12-06T19:30:00Z'))), '2026-12-06T19:00:00.000Z')
  // Sunday 23:30 Tashkent still belongs to the week before
  assert.equal(iso(tashkentWeekStart(new Date('2026-12-06T18:30:00Z'))), '2026-11-29T19:00:00.000Z')
})

test('the week only moves forward on Monday', () => {
  const starts = new Set<string>()
  for (let h = 0; h < 7 * 24; h++) starts.add(iso(tashkentWeekStart(new Date(Date.parse('2026-12-06T19:00:00Z') + h * 3_600_000))))
  assert.deepEqual([...starts], ['2026-12-06T19:00:00.000Z'])
})
