import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { areaOf, areaOfPath, homeOf, landingFor, mayOpen } from '../shared/utils/areas'
import { answeredByQuestion, speakingSteps } from '../shared/utils/speaking'
import { AGAIN_MINUTES, scheduleReview, TOP_WORD_BOX } from '../shared/utils/word-review'

describe('shared/utils/areas (role partitioning & open-redirect guard)', () => {
  it('maps roles to areas and home routes', () => {
    assert.equal(areaOf('admin'), 'admin')
    assert.equal(areaOf('teacher'), 'teacher')
    assert.equal(areaOf('center_owner'), 'teacher')
    assert.equal(areaOf('student'), 'student')
    assert.equal(areaOf(null), 'student')
    assert.equal(homeOf('admin'), '/admin')
    assert.equal(homeOf('teacher'), '/teacher')
    assert.equal(homeOf('student'), '/dashboard')
  })

  it('classifies paths and enforces role access boundaries', () => {
    assert.equal(areaOfPath('/admin/users'), 'admin')
    assert.equal(areaOfPath('/builder/tests/123'), 'staff')
    assert.equal(areaOfPath('/teacher/classes'), 'teacher')
    assert.equal(areaOfPath('/dashboard'), 'student')
    assert.equal(areaOfPath('/tests/mock-1'), 'shared')

    assert.equal(mayOpen('student', '/admin'), false)
    assert.equal(mayOpen('student', '/teacher'), false)
    assert.equal(mayOpen('student', '/builder'), false)
    assert.equal(mayOpen('student', '/dashboard'), true)
    assert.equal(mayOpen('teacher', '/builder'), true)
    assert.equal(mayOpen('teacher', '/admin'), false)
    assert.equal(mayOpen('admin', '/courses/manage/abc'), true)
    assert.equal(mayOpen('admin', '/classes/abc'), true)
  })

  it('prevents open redirects and cross-role landings in landingFor', () => {
    assert.equal(landingFor('student', '//evil.example.com'), '/dashboard')
    assert.equal(landingFor('student', 'https://evil.example.com'), '/dashboard')
    assert.equal(landingFor('student', '/auth/google'), '/dashboard')
    assert.equal(landingFor('student', '/login?next=/dashboard'), '/dashboard')
    assert.equal(landingFor('student', '/admin/users'), '/dashboard')
    assert.equal(landingFor('student', '/tests/sample-test?part=1'), '/tests/sample-test?part=1')
    assert.equal(landingFor('teacher', '/teacher/courses'), '/teacher/courses')
  })
})

describe('shared/utils/speaking (step sequencing)', () => {
  it('builds Multilevel speaking steps with longer Part 1.2 opening picture turn', () => {
    assert.equal(answeredByQuestion(1, 'MULTILEVEL'), true)
    assert.equal(answeredByQuestion(2, 'MULTILEVEL'), true)
    assert.equal(answeredByQuestion(3, 'MULTILEVEL'), false)

    const steps = speakingSteps([
      { id: 'p2', partNumber: 2, questions: ['Describe the two pictures.', 'Follow-up question?'] },
      { id: 'p3', partNumber: 3, questions: ['Cue card topic'] }
    ])
    assert.equal(steps.length, 3)
    assert.equal(steps[0]?.prepSeconds, 10)
    assert.equal(steps[0]?.speakSeconds, 45)
    assert.equal(steps[1]?.prepSeconds, 5)
    assert.equal(steps[1]?.speakSeconds, 30)
    assert.equal(steps[2]?.prepSeconds, 60)
    assert.equal(steps[2]?.speakSeconds, 120)
  })

  it('builds IELTS speaking steps with question-by-question Part 1 & 3 and single-turn Part 2', () => {
    assert.equal(answeredByQuestion(1, 'IELTS'), true)
    assert.equal(answeredByQuestion(2, 'IELTS'), false)
    assert.equal(answeredByQuestion(3, 'IELTS'), true)

    const steps = speakingSteps([
      { id: 'i1', partNumber: 1, exam: 'IELTS', questions: ['Q1', 'Q2'] },
      { id: 'i2', partNumber: 2, exam: 'IELTS', questions: ['Cue card'] },
      { id: 'i3', partNumber: 3, exam: 'IELTS', questions: ['D1'] }
    ])
    assert.equal(steps.length, 4)
    assert.equal(steps[0]?.speakSeconds, 30)
    assert.equal(steps[2]?.prepSeconds, 60)
    assert.equal(steps[2]?.speakSeconds, 120)
    assert.equal(steps[3]?.speakSeconds, 60)
  })
})

describe('shared/utils/word-review (Leitner spaced repetition)', () => {
  const now = new Date('2026-11-30T00:00:00Z')

  it('resets word to box 1 on "again" and marks lapse when falling from box > 1', () => {
    const fromNew = scheduleReview(0, 'again', now)
    assert.equal(fromNew.box, 1)
    assert.equal(fromNew.lapse, false)
    assert.equal(fromNew.dueAt.getTime() - now.getTime(), AGAIN_MINUTES * 60_000)

    const fromBox3 = scheduleReview(3, 'again', now)
    assert.equal(fromBox3.box, 1)
    assert.equal(fromBox3.lapse, true)
  })

  it('keeps word in current box (min 1) on "hard" with shorter interval', () => {
    const r = scheduleReview(3, 'hard', now)
    assert.equal(r.box, 3)
    assert.equal(r.days, 2)
    assert.equal(r.lapse, false)
  })

  it('advances word box on "good" up to TOP_WORD_BOX and schedules 30 days once known', () => {
    const r0 = scheduleReview(0, 'good', now)
    assert.equal(r0.box, 1)
    assert.equal(r0.days, 1)

    const rTop = scheduleReview(TOP_WORD_BOX, 'good', now)
    assert.equal(rTop.box, TOP_WORD_BOX)
    assert.equal(rTop.days, 30)
  })
})
