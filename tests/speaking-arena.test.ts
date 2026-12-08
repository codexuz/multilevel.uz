import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arenaName, bestPartner, canPair, nextSpeaker, pairTopic, type QueueEntry } from '../shared/utils/speaking-arena'

const q = (userId: string, level: string, o: Partial<QueueEntry> = {}): QueueEntry => ({ userId, level, topic: 'RANDOM', similarLevel: true, waited: 0, ...o })

test('similar level pairs the same level, and the next one only after a wait', () => {
  assert.equal(canPair(q('a', 'B1'), q('b', 'B1')), true)
  assert.equal(canPair(q('a', 'B1'), q('b', 'B2')), false)
  assert.equal(canPair(q('a', 'B1', { waited: 31 }), q('b', 'B2', { waited: 31 })), true)
  assert.equal(canPair(q('a', 'B1', { waited: 31 }), q('b', 'B2', { waited: 5 })), false)
  assert.equal(canPair(q('a', 'A2', { waited: 99 }), q('b', 'B2', { waited: 99 })), false)
  assert.equal(canPair(q('a', 'A2', { similarLevel: false }), q('b', 'C1', { similarLevel: false })), true)
  assert.equal(canPair(q('a', 'B1'), q('a', 'B1')), false)
})

test('the best partner: same level, then topic, then not just met, never blocked', () => {
  const me = q('me', 'B1', { topic: 'IELTS', similarLevel: false })
  const others = [q('far', 'C1', { similarLevel: false, waited: 60 }), q('ielts', 'B1', { topic: 'IELTS' }), q('daily', 'B1', { topic: 'DAILY', waited: 50 })]
  assert.equal(bestPartner(me, others, new Set(), new Set())?.userId, 'ielts')
  assert.equal(bestPartner(me, others, new Set(['ielts']), new Set())?.userId, 'daily')
  assert.equal(bestPartner(me, others, new Set(), new Set(['ielts', 'daily']))?.userId, 'far')
  assert.equal(bestPartner(q('me', 'B1'), [q('x', 'C1')], new Set(), new Set()), null)
})

test('pair topic', () => {
  assert.equal(pairTopic('RANDOM', 'IELTS'), 'IELTS')
  assert.equal(pairTopic('DAILY', 'DAILY'), 'DAILY')
  assert.equal(pairTopic('DAILY', 'IELTS'), 'RANDOM')
})

test('next speaker: a raised hand first, then the order, skipping who left', () => {
  assert.equal(nextSpeaker({ order: ['a', 'b', 'c'], speaker: 'a' }, ['a', 'b', 'c']), 'b')
  assert.equal(nextSpeaker({ order: ['a', 'b', 'c'], speaker: 'c' }, ['a', 'b', 'c']), 'a')
  assert.equal(nextSpeaker({ order: ['a', 'b', 'c'], speaker: 'a' }, ['a', 'c']), 'c')
  assert.equal(nextSpeaker({ order: ['a', 'b', 'c'], speaker: 'a', hands: ['c'] }, ['a', 'b', 'c']), 'c')
  assert.equal(nextSpeaker({ order: ['a', 'b', 'c'], speaker: 'a', hands: ['x'] }, ['a', 'b', 'c']), 'b')
  assert.equal(nextSpeaker({ order: ['a'], speaker: 'a' }, []), null)
})

test('names others see', () => {
  assert.equal(arenaName('Aziza Karimova'), 'Aziza K.')
  assert.equal(arenaName('  Bob  '), 'Bob')
  assert.equal(arenaName(null), 'Student')
})
