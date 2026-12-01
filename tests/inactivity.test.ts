import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  INACTIVE_PURGE_DAYS,
  INACTIVE_WARN_AFTER_DAYS,
  INACTIVE_WARN_GRACE_DAYS,
  classifyInactiveUser
} from '../server/utils/inactivity'

const DAY_MS = 24 * 60 * 60 * 1000
const now = new Date('2026-12-01T00:00:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * DAY_MS)

describe('server/utils/inactivity (30-day inactive student purge)', () => {
  it('never warns or purges admins or teachers regardless of inactivity', () => {
    assert.equal(classifyInactiveUser({ role: 'admin', lastActiveAt: daysAgo(120), inactivityWarnedAt: daysAgo(30), hasTelegram: true }, now), 'keep')
    assert.equal(classifyInactiveUser({ role: 'teacher', lastActiveAt: daysAgo(120), inactivityWarnedAt: null, hasTelegram: false }, now), 'keep')
  })

  it('keeps active students under the warning threshold', () => {
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(10), inactivityWarnedAt: null, hasTelegram: true }, now), 'keep')
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(INACTIVE_WARN_AFTER_DAYS - 1), inactivityWarnedAt: null, hasTelegram: true }, now), 'keep')
  })

  it('warns Telegram-linked students before purging and enforces the 7-day grace window', () => {
    // At 23 days inactive, send warning first
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(INACTIVE_WARN_AFTER_DAYS), inactivityWarnedAt: null, hasTelegram: true }, now), 'warn')
    // Even if already 45 days inactive on first run, warn first so Telegram message arrives before deletion
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(45), inactivityWarnedAt: null, hasTelegram: true }, now), 'warn')
    // Within 7-day grace window after warning -> keep
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(35), inactivityWarnedAt: daysAgo(INACTIVE_WARN_GRACE_DAYS - 1), hasTelegram: true }, now), 'keep')
    // Past 30 days inactive AND >= 7 days after warning -> purge
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(INACTIVE_PURGE_DAYS), inactivityWarnedAt: daysAgo(INACTIVE_WARN_GRACE_DAYS), hasTelegram: true }, now), 'purge')
  })

  it('purges non-Telegram students only after the full 30-day threshold', () => {
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(29), inactivityWarnedAt: null, hasTelegram: false }, now), 'keep')
    assert.equal(classifyInactiveUser({ role: 'student', lastActiveAt: daysAgo(INACTIVE_PURGE_DAYS), inactivityWarnedAt: null, hasTelegram: false }, now), 'purge')
  })
})
