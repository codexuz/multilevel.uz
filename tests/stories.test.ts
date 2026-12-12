import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cleanSlide, cleanStoryInput, firstUnseen, orderStories, storyCoverOf, storyFits, storySeen, storyStatus } from '../shared/utils/stories'

const ID = '11111111-1111-4111-8111-111111111111'

describe('shared/utils/stories', () => {
  it('checks a slide: media link, kind, time, caption and link', () => {
    const img = cleanSlide({ id: ID, url: 'https://cdn.example.com/a.jpg', duration: 99999, caption: '  Hi  ', linkUrl: '/tests', linkLabel: 'Go' })!
    assert.equal(img.id, ID)
    assert.equal(img.kind, 'IMAGE')
    assert.equal(img.duration, 15000)
    assert.equal(img.caption, 'Hi')
    assert.equal(img.linkUrl, '/tests')
    assert.equal(img.linkLabel, 'Go')
    const vid = cleanSlide({ url: 'https://cdn.example.com/b.mp4?x=1', linkLabel: 'No link' })!
    assert.equal(vid.kind, 'VIDEO')
    assert.equal(vid.duration, 0)
    assert.equal(vid.linkLabel, null)
    assert.match(vid.id, /^[0-9a-f-]{36}$/)
    assert.equal(cleanSlide({ url: 'javascript:alert(1)' }), null)
    assert.equal(cleanSlide({ url: '//evil.example/x.png' }), null)
    assert.equal(cleanSlide({ url: 'https://x.example/a.png', duration: 100 })!.duration, 3000)
  })

  it('checks a story: name, slides, targeting and dates', () => {
    const ok = cleanStoryInput({ title: ' New tests this week, all of them ', slides: [{ id: ID, url: 'https://x.example/a.png' }, { id: ID, url: 'https://x.example/b.png' }], audiences: ['student', 'admin'], exams: ['IELTS', 'TOEFL'] })
    assert.deepEqual(ok.errors, [])
    assert.equal((ok.values.title as string).length, 24)
    const slides = ok.values.slides as { id: string }[]
    assert.equal(slides.length, 2)
    assert.notEqual(slides[0]!.id, slides[1]!.id)
    assert.deepEqual(ok.values.audiences, ['student'])
    assert.deepEqual(ok.values.exams, ['IELTS'])

    const bad = cleanStoryInput({ title: '', slides: [{ url: 'nope' }], startsAt: '2026-05-02', endsAt: '2026-05-01' })
    assert.deepEqual(bad.errors, ['Give the story a name', 'Every slide needs a photo or a video', 'Add at least one slide', 'The end must come after the start'])
    assert.deepEqual(cleanStoryInput({ active: false }, true).values, { active: false })
  })

  it('keeps to the targeting and tells where a story stands', () => {
    const s = { audiences: ['teacher'], exams: ['MULTILEVEL'], locales: [] as string[] }
    assert.equal(storyFits(s, { audience: 'teacher', exam: 'MULTILEVEL', locale: 'uz' }), true)
    assert.equal(storyFits(s, { audience: 'student', exam: 'MULTILEVEL', locale: 'uz' }), false)
    assert.equal(storyFits(s, { audience: 'teacher', exam: null, locale: 'uz' }), false)
    assert.equal(storyFits(s, { audience: 'admin', exam: null, locale: null }), true)
    const now = new Date('2026-06-01T12:00:00Z')
    const base = { active: true, startsAt: null, endsAt: null, slides: [1] }
    assert.equal(storyStatus(base, now), 'LIVE')
    assert.equal(storyStatus({ ...base, active: false }, now), 'PAUSED')
    assert.equal(storyStatus({ ...base, endsAt: '2026-05-01' }, now), 'ENDED')
    assert.equal(storyStatus({ ...base, startsAt: '2026-07-01' }, now), 'SCHEDULED')
    assert.equal(storyStatus({ ...base, slides: [] }, now), 'EMPTY')
  })

  it('opens at the first slide not seen and puts unseen stories first', () => {
    const sl = (id: string) => ({ id, kind: 'IMAGE' as const, url: `https://x.example/${id}.png`, duration: 5000, caption: null, linkUrl: null, linkLabel: null })
    const a = { id: 'a', slides: [sl('1'), sl('2')], seen: ['1', '2'] }
    const b = { id: 'b', slides: [sl('3'), sl('4')], seen: ['3'] }
    const c = { id: 'c', slides: [sl('5')], seen: [] }
    assert.equal(storySeen(a), true)
    assert.equal(storySeen(b), false)
    assert.equal(firstUnseen(a), 0)
    assert.equal(firstUnseen(b), 1)
    assert.deepEqual(orderStories([a, b, c]).map(s => s.id), ['b', 'c', 'a'])
    assert.equal(storyCoverOf(null, [{ ...sl('9'), kind: 'VIDEO' }, sl('8')]), 'https://x.example/8.png')
    assert.equal(storyCoverOf('https://x.example/c.png', [sl('8')]), 'https://x.example/c.png')
  })
})
