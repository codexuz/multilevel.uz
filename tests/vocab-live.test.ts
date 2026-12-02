import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  assignBalancedTeams,
  buildLiveQuestion,
  distributeRelayOptions,
  scoreKahootAnswer,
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
})
