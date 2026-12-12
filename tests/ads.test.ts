import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { adFits, adReportCsv, adStatus, cleanAdInput, cleanAdLink, isExternalAdLink } from '../shared/utils/ads'

describe('shared/utils/ads', () => {
  it('takes https links and site pages, refuses the rest', () => {
    assert.equal(cleanAdLink(' https://example.com/x?a=1 '), 'https://example.com/x?a=1')
    assert.equal(cleanAdLink('/packs/ielts'), '/packs/ielts')
    assert.equal(cleanAdLink('//evil.example'), null)
    assert.equal(cleanAdLink('javascript:alert(1)'), null)
    assert.equal(cleanAdLink('/a b'), null)
    assert.equal(cleanAdLink(''), null)
    assert.equal(isExternalAdLink('/packs'), false)
    assert.equal(isExternalAdLink('https://example.com/'), true)
  })

  it('checks what an admin sends', () => {
    const ok = cleanAdInput({ title: '  Summer course ', linkUrl: 'https://example.com', placements: ['dashboard', 'exam'], audiences: ['student', 'admin'], priority: 99, dailyCap: -4 })
    assert.deepEqual(ok.errors, [])
    assert.equal(ok.values.title, 'Summer course')
    assert.deepEqual(ok.values.placements, ['dashboard'])
    assert.deepEqual(ok.values.audiences, ['student'])
    assert.equal(ok.values.priority, 10)
    assert.equal(ok.values.dailyCap, 0)
    assert.equal(ok.values.kind, 'SPONSOR')
    assert.equal(ok.values.buyers, 'ALL')

    const bad = cleanAdInput({ title: '', linkUrl: 'ftp://x', imageUrl: '/local.png', startsAt: '2026-05-02', endsAt: '2026-05-01' })
    assert.equal(bad.errors.length, 4)

    const part = cleanAdInput({ active: false }, true)
    assert.deepEqual(part.values, { active: false })
    assert.deepEqual(part.errors, [])
  })

  it('tells where an ad stands', () => {
    const now = new Date('2026-06-01T12:00:00Z')
    const base = { active: true, startsAt: null, endsAt: null, placements: ['tests'] }
    assert.equal(adStatus(base, now), 'RUNNING')
    assert.equal(adStatus({ ...base, active: false }, now), 'PAUSED')
    assert.equal(adStatus({ ...base, endsAt: '2026-05-01' }, now), 'ENDED')
    assert.equal(adStatus({ ...base, startsAt: '2026-07-01' }, now), 'SCHEDULED')
    assert.equal(adStatus({ ...base, placements: [] }, now), 'NOWHERE')
  })

  it('keeps to the targeting', () => {
    const ad = { audiences: ['student'], exams: ['IELTS'], locales: ['uz'], buyers: 'FREE' }
    const v = { audience: 'student' as const, exam: 'IELTS', locale: 'uz', paying: false }
    assert.equal(adFits(ad, v), true)
    assert.equal(adFits(ad, { ...v, audience: 'teacher' }), false)
    assert.equal(adFits(ad, { ...v, exam: 'MULTILEVEL' }), false)
    assert.equal(adFits(ad, { ...v, exam: null }), false)
    assert.equal(adFits(ad, { ...v, locale: 'ru' }), false)
    assert.equal(adFits(ad, { ...v, paying: true }), false)
    assert.equal(adFits({ ...ad, buyers: 'PAYING' }, { ...v, paying: true }), true)
    assert.equal(adFits(ad, { ...v, audience: 'admin', exam: null }), true)
    assert.equal(adFits({ audiences: [], exams: [], locales: [], buyers: 'ALL' }, { audience: 'guest', exam: null, locale: null, paying: false }), true)
  })

  it('writes the report as CSV with a total', () => {
    const csv = adReportCsv('Course, "new"', [
      { day: '2026-06-01', placement: 'dashboard', views: 200, clicks: 5 },
      { day: '2026-06-02', placement: 'answers', views: 0, clicks: 0 }
    ])
    const lines = csv.trim().split('\n')
    assert.equal(lines[0], 'Ad,Day,Place,Views,Clicks,Click rate')
    assert.equal(lines[1], '"Course, ""new""",2026-06-01,Student dashboard,200,5,2.50%')
    assert.equal(lines[2], '"Course, ""new""",2026-06-02,Answer pages,0,0,')
    assert.equal(lines[3], '"Course, ""new""",Total,,200,5,2.50%')
  })
})
