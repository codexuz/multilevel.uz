import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { pemOf } from '../server/utils/firebase'

// A service-account private key as the JSON file has it, and the ways it gets mangled on its way into .env.
const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const readable = (k: string | null) => {
  if (!k) return false
  try {
    createPrivateKey(k)
    return true
  } catch {
    return false
  }
}

test('a key with real line breaks is kept', () => assert.ok(readable(pemOf(pem))))
test('\\n written as text (as in the JSON file) becomes line breaks', () => assert.ok(readable(pemOf(pem.replace(/\n/g, '\\n')))))
test('line breaks lost or turned into spaces are rebuilt', () => {
  assert.ok(readable(pemOf(pem.replace(/\n/g, ' '))))
  assert.ok(readable(pemOf(pem.replace(/\n/g, ''))))
})
test('Windows line ends are fine', () => assert.ok(readable(pemOf(pem.replace(/\n/g, '\r\n')))))
test('only the first line (a cut-off multi-line value) is not a key', () => assert.equal(pemOf('-----BEGIN PRIVATE KEY-----'), null))
test('something else entirely is not a key', () => assert.equal(pemOf('AIzaSyD-not-a-key'), null))
