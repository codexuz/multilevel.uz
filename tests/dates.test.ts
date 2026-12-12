import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localeDate } from '../shared/utils/dates'

test('a month and its year read in the interface language', () => {
  assert.equal(localeDate('2026-12-15', 'uz-Latn-UZ', { month: 'long', year: 'numeric' }), 'Dekabr 2026')
  assert.equal(localeDate('2026-12-15', 'en-GB', { month: 'long', year: 'numeric' }), 'December 2026')
  assert.equal(localeDate('2026-12-15', 'ru-RU', { month: 'long', year: 'numeric' }), 'декабрь 2026 г.')
  assert.equal(localeDate('2026-10-22', 'uz-Latn-UZ', { day: 'numeric', month: 'long', year: 'numeric' }), '22-oktabr, 2026')
})
