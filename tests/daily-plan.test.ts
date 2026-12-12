import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type DayInput, dailyPlan, daysLeftInWeek, sectionDay, skillOfDay } from '../shared/utils/daily-plan'

const base: DayInput = {
  exam: 'MULTILEVEL',
  today: '2026-12-14', // a Monday
  target: 51,
  scores: { LISTENING: 55, READING: 40, WRITING: null, SPEAKING: 48 },
  offered: ['LISTENING', 'READING', 'WRITING', 'SPEAKING'],
  sectionsLeft: [],
  practise: {},
  doneToday: { skills: [], section: null },
  level: 'B1',
  wordsDue: 0,
  mistakes: 0,
  talk: null
}

test('days left in the week run Monday 7 to Sunday 1', () => {
  assert.equal(daysLeftInWeek('2026-12-14'), 7)
  assert.equal(daysLeftInWeek('2026-12-18'), 3)
  assert.equal(daysLeftInWeek('2026-12-20'), 1)
})

test('a section day keeps pace with the sections left', () => {
  assert.equal(sectionDay(0, '2026-12-20'), false)
  assert.equal(sectionDay(2, '2026-12-14'), false) // 2 left, 7 days: not yet
  assert.equal(sectionDay(2, '2026-12-17'), true) // Thursday, 4 days: every other day
  assert.equal(sectionDay(1, '2026-12-20'), true)
})

test('the day\'s skill goes round, furthest behind first, and only offered skills', () => {
  const seen = new Set(Array.from({ length: 4 }, (_, i) => skillOfDay({ ...base, today: `2026-12-${14 + i}` })))
  assert.equal(seen.size, 4)
  const only = Array.from({ length: 6 }, (_, i) => skillOfDay({ ...base, offered: ['READING', 'LISTENING'], today: `2026-12-${14 + i}` }))
  assert.deepEqual(new Set(only), new Set(['READING', 'LISTENING']))
})

test('a practice day: one part, a beginner on part 1, a weak spot otherwise', () => {
  const [p] = dailyPlan(base)
  assert.equal(p!.key, 'practice')
  const k = skillOfDay(base)
  assert.match(p!.to, new RegExp(`skill=${k}$`))
  const [b] = dailyPlan({ ...base, level: 'A2' })
  assert.match(b!.to, /&part=1$/)
  const [w] = dailyPlan({ ...base, practise: { [k]: '/tests/x/reading?part=3' } })
  assert.equal(w!.to, '/tests/x/reading?part=3')
  const [d] = dailyPlan({ ...base, doneToday: { skills: [k], section: null } })
  assert.equal(d!.done, true)
})

test('a section day, and a section done today stays done', () => {
  const [s] = dailyPlan({ ...base, today: '2026-12-19', sectionsLeft: ['WRITING', 'READING'] })
  assert.deepEqual([s!.key, s!.skill, s!.done], ['section', 'WRITING', false])
  // None sat yet: the shortest first.
  const fresh = { ...base, scores: { LISTENING: null, READING: null, WRITING: null, SPEAKING: null } }
  const [f] = dailyPlan({ ...fresh, today: '2026-12-19', sectionsLeft: ['READING', 'WRITING', 'LISTENING'] })
  assert.equal(f!.skill, 'LISTENING')
  const [t] = dailyPlan({ ...base, doneToday: { skills: ['READING'], section: 'READING' } })
  assert.deepEqual([t!.key, t!.skill, t!.done], ['section', 'READING', true])
})

test('words, speaking and mistakes only when they apply', () => {
  assert.deepEqual(dailyPlan(base).map(i => i.key), ['practice'])
  const all = dailyPlan({ ...base, wordsDue: 12, mistakes: 3, talk: { left: 240, used: 60, topic: 'Food' } })
  assert.deepEqual(all.map(i => i.key), ['practice', 'words', 'talk', 'mistakes'])
  assert.equal(all.find(i => i.key === 'talk')!.done, true)
  assert.equal(all.find(i => i.key === 'words')!.minutes, 3)
})
