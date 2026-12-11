import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { USAGE_PATH_RE, usageFeatureOf, usagePathOf } from '../shared/utils/usage'
import { summarizeUsage } from '../server/utils/usage'

describe('usagePathOf', () => {
  it('names a page by its route, keeping the exam skill', () => {
    assert.equal(usagePathOf('/tests/:slug()/:skill()', { slug: 'cambridge-18', skill: 'reading' }), '/tests/[slug]/READING')
    assert.equal(usagePathOf('/tests/:slug()/:skill()/review', { skill: 'LISTENING' }), '/tests/[slug]/LISTENING/review')
    assert.equal(usagePathOf('/tests/:slug()/:skill()', { skill: 'nonsense' }), '/tests/[slug]/[skill]')
    assert.equal(usagePathOf('/results/:id()'), '/results/[id]')
    assert.equal(usagePathOf('/'), '/')
    assert.equal(usagePathOf('/:slug(.*)*'), '/[...slug]')
  })
  it('makes names the server accepts', () => {
    for (const p of ['/tests/[slug]/READING', '/results/[id]', '/', '/[...slug]', '/teacher/vocabulary/live/[pin]']) assert.ok(USAGE_PATH_RE.test(p), p)
    for (const p of ['tests', '/a b', '/<script>', `/${'x'.repeat(130)}`]) assert.ok(!USAGE_PATH_RE.test(p), p)
  })
})

describe('usageFeatureOf', () => {
  it('puts each page in its feature', () => {
    const cases: [string, string][] = [
      ['/tests/[slug]/LISTENING', 'listening'],
      ['/tests/[slug]/WRITING', 'writing'],
      ['/tests/[slug]/READING/result', 'results'],
      ['/tests/[slug]/READING/review', 'results'],
      ['/results/[id]', 'results'],
      ['/tests', 'catalogue'],
      ['/tests/[slug]', 'catalogue'],
      ['/discover/dictation/[id]', 'dictation'],
      ['/teacher/dictation/[id]', 'dictation'],
      ['/discover', 'discover'],
      ['/discover/vocab/[id]/play', 'vocab-decks'],
      ['/words/review', 'words'],
      ['/speaking/rooms/[id]', 'live-speaking'],
      ['/live', 'live-mock'],
      ['/teacher', 'dashboard'],
      ['/teacher/students', 'students'],
      ['/builder/tests/[id]', 'builder'],
      ['/classes/[id]', 'classes'],
      ['/teacher/classes', 'online'],
      ['/reading/[slug]', 'answers'],
      ['/', 'home'],
      ['/something/new', 'other']
    ]
    for (const [path, feature] of cases) assert.equal(usageFeatureOf(path), feature, path)
  })
})

describe('summarizeUsage', () => {
  it('sums time per feature, page and person, counting each person once', () => {
    const out = summarizeUsage([
      { userId: 'a', path: '/tests/[slug]/READING', seconds: 600, views: 2 },
      { userId: 'a', path: '/words', seconds: 60, views: 1 },
      { userId: 'b', path: '/tests/[slug]/READING', seconds: 300, views: 1 },
      { userId: 'c', path: '/words', seconds: 0, views: 1 }
    ])
    assert.deepEqual(out.features.map(f => [f.key, f.seconds, f.users]), [['reading', 900, 2], ['words', 60, 2]])
    assert.deepEqual(out.pages[0], { path: '/tests/[slug]/READING', feature: 'reading', seconds: 900, views: 3, users: 2 })
    assert.deepEqual(out.people.map(p => [p.userId, p.seconds, p.topFeature]), [['a', 660, 'reading'], ['b', 300, 'reading']])
  })
})
