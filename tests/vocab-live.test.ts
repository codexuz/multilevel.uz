import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  assignBalancedTeams,
  buildLiveQuestion,
  DEFAULT_VOCAB_LIVE_CONFIG,
  distributeRelayOptions,
  isDoubleQuestion,
  normalizeLiveConfig,
  scoreKahootAnswer,
  scoreLiveAnswer,
  teamsForSize,
  summarizeHardestWords,
  type LiveCardSource
} from '../shared/utils/vocab-live'

const CARDS: LiveCardSource[] = [
  { id: '1', term: 'ubiquitous', partOfSpeech: 'adj', ipa: '/juːˈbɪk.wɪ.təs/', definition: 'found everywhere', translationUz: 'hamma joyda uchraydigan', translationRu: 'вездесущий' },
  { id: '2', term: 'mitigate', partOfSpeech: 'verb', ipa: null, definition: 'make less severe', translationUz: 'yumshatmoq', translationRu: 'смягчать' },
  { id: '3', term: 'scarce', partOfSpeech: 'adj', ipa: null, definition: 'in short supply', translationUz: 'tanqis', translationRu: 'дефицитный' },
  { id: '4', term: 'resilient', partOfSpeech: 'adj', ipa: null, definition: 'able to recover quickly', translationUz: 'bardoshli', translationRu: 'стойкий' },
  { id: '5', term: 'ambiguous', partOfSpeech: 'adj', ipa: null, definition: 'open to more than one meaning', translationUz: 'noaniq', translationRu: 'двусмысленный' },
  { id: '6', term: 'deteriorate', partOfSpeech: 'verb', ipa: null, definition: 'become progressively worse', translationUz: 'yomonlashmoq', translationRu: 'ухудшаться' }
]

describe('shared/utils/vocab-live (Kahoot & Quizlet Live engine)', () => {
  it('builds 4-option multiple choice questions in EN->UZ, UZ->EN, DEF->WORD, and AUDIO->WORD modes', () => {
    const q1 = buildLiveQuestion(CARDS[0]!, CARDS, 'EN_TO_LOCAL', 'uz', 0)
    assert.equal(q1.prompt, 'ubiquitous')
    assert.equal(q1.correctText, 'hamma joyda uchraydigan')
    assert.equal(q1.options.length, 4)
    assert.equal(q1.options[q1.correctIndex], q1.correctText)

    const q2 = buildLiveQuestion(CARDS[1]!, CARDS, 'LOCAL_TO_EN', 'ru', 1)
    assert.equal(q2.prompt, 'смягчать')
    assert.equal(q2.correctText, 'mitigate')
    assert.equal(q2.options[q2.correctIndex], 'mitigate')

    const q3 = buildLiveQuestion(CARDS[2]!, CARDS, 'AUDIO_TO_WORD', 'uz', 2)
    assert.equal(q3.prompt, '')
    assert.equal(q3.audioTerm, 'scarce')
    assert.equal(q3.correctText, 'scarce')
  })

  it('scores faster answers and streaks higher while giving 0 for wrong answers', () => {
    assert.equal(scoreKahootAnswer(false, 500, 15000, 0), 0)
    const fast = scoreKahootAnswer(true, 1000, 15000, 1)
    const slow = scoreKahootAnswer(true, 14000, 15000, 1)
    assert.ok(fast > slow, 'faster answer should score more')
    const streak3 = scoreKahootAnswer(true, 5000, 15000, 3)
    const streak1 = scoreKahootAnswer(true, 5000, 15000, 1)
    assert.equal(streak3 - streak1, 200)
  })

  it('assigns balanced teams across players', () => {
    const map = assignBalancedTeams(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 3)
    assert.equal(map.size, 7)
    const counts = new Map<string, number>()
    for (const tid of map.values()) counts.set(tid, (counts.get(tid) ?? 0) + 1)
    assert.equal(counts.size, 3)
    const sizes = [...counts.values()]
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1)
  })

  it('distributes Quizlet Live relay options so EXACTLY ONE teammate has the correct answer', () => {
    const members = ['p1', 'p2', 'p3', 'p4']
    const distractors = ['mitigate', 'scarce', 'resilient', 'ambiguous', 'deteriorate', 'alleviate', 'plausible', 'coherent']
    for (let trial = 0; trial < 20; trial++) {
      const dist = distributeRelayOptions('ubiquitous', distractors, members, 4)
      let holders = 0
      for (const pid of members) {
        const opts = dist[pid]!
        assert.ok(opts.length >= 2 && opts.length <= 4)
        // No duplicates on a single phone
        assert.equal(new Set(opts).size, opts.length)
        if (opts.includes('ubiquitous')) holders++
      }
      assert.equal(holders, 1, 'exactly one teammate must hold the right answer')
    }
  })

  it('ranks hardest words by lowest accuracy first', () => {
    const ranked = summarizeHardestWords([
      { cardId: '1', term: 'easy', translation: 'oson', correct: 9, wrong: 1 },
      { cardId: '2', term: 'hard', translation: 'qiyin', correct: 1, wrong: 9 },
      { cardId: '3', term: 'medium', translation: 'o‘rtacha', correct: 5, wrong: 5 }
    ])
    assert.equal(ranked[0]?.term, 'hard')
    assert.equal(ranked[0]?.accuracy, 10)
    assert.equal(ranked[2]?.term, 'easy')
  })

  it('keeps settings in range and questions within the deck', () => {
    const c = normalizeLiveConfig({ timePerQuestion: 999, questionCount: 500, teamCount: 1, maxPlayers: 5000, countdownSeconds: -3, mode: 'NOPE' as never, scoring: 'ACCURACY', groupId: 'not-a-uuid' }, 20)
    assert.equal(c.timePerQuestion, 120)
    assert.equal(c.questionCount, 20)
    assert.equal(c.teamCount, 2)
    assert.equal(c.maxPlayers, 200)
    assert.equal(c.countdownSeconds, 0)
    assert.equal(c.mode, 'CLASSIC')
    assert.equal(c.scoring, 'ACCURACY')
    assert.equal(c.groupId, null)
    // Unset values come from the base (the game's current settings), not the defaults.
    const kept = normalizeLiveConfig({ autoAdvance: true }, 20, { ...DEFAULT_VOCAB_LIVE_CONFIG, timePerQuestion: 45 })
    assert.equal(kept.timePerQuestion, 45)
    assert.equal(kept.autoAdvance, true)
  })

  it('keeps only known grammar exercise types, once each, in the editor order', () => {
    assert.deepEqual(normalizeLiveConfig({}, 20).grammarTypes, [])
    const c = normalizeLiveConfig({ grammarTypes: ['MATCHING', 'NOPE', 'SINGLE_CHOICE', 'MATCHING', 'SPEAKING'] as never }, 20)
    assert.deepEqual(c.grammarTypes, ['SINGLE_CHOICE', 'MATCHING'])
    // A change that leaves the types out keeps the game's current ones.
    assert.deepEqual(normalizeLiveConfig({ autoAdvance: true }, 20, c).grammarTypes, ['SINGLE_CHOICE', 'MATCHING'])
  })

  it('scores by the chosen rule: double for the last quarter, flat for accuracy', () => {
    assert.equal(isDoubleQuestion('STANDARD', 11, 12), false)
    assert.equal(isDoubleQuestion('DOUBLE_FINAL', 8, 12), false)
    assert.equal(isDoubleQuestion('DOUBLE_FINAL', 9, 12), true)
    assert.equal(isDoubleQuestion('DOUBLE_FINAL', 3, 4), true)
    const fast = { correct: true, elapsedMs: 0, timeLimitMs: 20000, streak: 1 }
    assert.equal(scoreLiveAnswer({ ...fast, scoring: 'STANDARD', double: false }), 1000)
    assert.equal(scoreLiveAnswer({ ...fast, scoring: 'STANDARD', double: true }), 2000)
    assert.equal(scoreLiveAnswer({ ...fast, elapsedMs: 19000, scoring: 'ACCURACY', double: false }), 1000)
    assert.equal(scoreLiveAnswer({ ...fast, correct: false, scoring: 'ACCURACY', double: true }), 0)
  })

  it('needs as many teams as the players and team size ask (2 to 10)', () => {
    assert.equal(teamsForSize(1, 3), 2)
    assert.equal(teamsForSize(7, 3), 3)
    assert.equal(teamsForSize(100, 2), 10)
  })

  it('gives the right relay card to a connected teammate when there is one', () => {
    for (let trial = 0; trial < 20; trial++) {
      const dist = distributeRelayOptions('ubiquitous', ['a', 'b', 'c', 'd', 'e', 'f', 'g'], ['p1', 'p2', 'p3'], 3, Math.random, ['p3'])
      assert.ok(dist.p3!.includes('ubiquitous'))
      assert.ok(!dist.p1!.includes('ubiquitous') && !dist.p2!.includes('ubiquitous'))
    }
  })
})
