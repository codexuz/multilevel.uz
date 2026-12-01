import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { computeListeningAudioStatus, isPlayableAudioContentType } from '../server/utils/audio-health'

describe('server/utils/audio-health (playable audio detection)', () => {
  it('accepts playable audio MIME types and rejects HTML/JSON error pages', () => {
    assert.equal(isPlayableAudioContentType('audio/mpeg', 'https://cdn.example.com/a'), true)
    assert.equal(isPlayableAudioContentType('audio/mp4; codecs=mp4a', 'https://cdn.example.com/a'), true)
    assert.equal(isPlayableAudioContentType('application/octet-stream', 'https://cdn.example.com/part1.mp3'), true)
    assert.equal(isPlayableAudioContentType('application/octet-stream', 'https://cdn.example.com/not-audio.bin'), false)
    assert.equal(isPlayableAudioContentType('text/html; charset=utf-8', 'https://cdn.example.com/part1.mp3'), false)
    assert.equal(isPlayableAudioContentType('application/json', 'https://cdn.example.com/part1.mp3'), false)
  })

  it('classifies Listening audio status accurately across whole-section and per-part audio', () => {
    const playable = new Map<string, boolean>([
      ['https://cdn.example.com/full.mp3', true],
      ['https://cdn.example.com/p1.mp3', true],
      ['https://cdn.example.com/p2.mp3', true],
      ['https://cdn.example.com/dead.mp3', false]
    ])

    // No listening section
    assert.equal(computeListeningAudioStatus(false, null, [], playable).audioStatus, 'NONE')

    // Playable whole-section recording covers all parts
    const whole = computeListeningAudioStatus(true, 'https://cdn.example.com/full.mp3', [null, null], playable)
    assert.equal(whole.audioStatus, 'PLAYABLE')
    assert.equal(whole.audioPlayable, true)
    assert.equal(whole.sectionAudioPlayable, true)

    // All parts individually playable
    const allParts = computeListeningAudioStatus(true, null, ['https://cdn.example.com/p1.mp3', 'https://cdn.example.com/p2.mp3'], playable)
    assert.equal(allParts.audioStatus, 'PLAYABLE')
    assert.equal(allParts.audioPlayable, true)
    assert.equal(allParts.audioPlayableParts, 2)

    // Only some parts playable
    const partial = computeListeningAudioStatus(true, 'https://cdn.example.com/dead.mp3', ['https://cdn.example.com/p1.mp3', 'https://cdn.example.com/dead.mp3'], playable)
    assert.equal(partial.audioStatus, 'PARTIAL')
    assert.equal(partial.audioPlayable, false)
    assert.equal(partial.audioPlayableParts, 1)
    assert.equal(partial.audioTotalParts, 2)

    // Dead URLs or missing audio
    const missing = computeListeningAudioStatus(true, 'https://cdn.example.com/dead.mp3', ['https://cdn.example.com/dead.mp3', null], playable)
    assert.equal(missing.audioStatus, 'MISSING')
    assert.equal(missing.audioPlayable, false)
  })
})
