import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publicName } from '../shared/utils/public-name'

test('others see a first name and an initial, never more', () => {
  assert.equal(publicName('Aziz Karimov'), 'Aziz K.')
  assert.equal(publicName('  Malika  Tursunova  Akramovna '), 'Malika A.')
  assert.equal(publicName('Aziz'), 'Aziz')
  assert.equal(publicName(''), null)
  assert.equal(publicName(null), null)
})
