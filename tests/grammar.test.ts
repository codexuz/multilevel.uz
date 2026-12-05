import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { errorWordIndex, grammarGameIcon, grammarShuffle, grammarSlug, grammarStars, relabelChoices, sameWords, sentenceTiles } from '../shared/utils/grammar'
import { sanitizeRichText } from '../server/utils/sanitize'

describe('shared/utils/grammar (Grammar Island helpers)', () => {
  it('computes 0–3 stars from per-game best scores and completion', () => {
    assert.equal(grammarStars({}, []), 0)
    assert.equal(grammarStars({ g1: 40, g2: 40 }, ['g1', 'g2']), 0)
    assert.equal(grammarStars({ g1: 100 }, ['g1', 'g2']), 1) // avg = 50
    assert.equal(grammarStars({ g1: 80, g2: 70 }, ['g1', 'g2']), 2) // avg = 75
    assert.equal(grammarStars({ g1: 95, g2: 90 }, ['g1', 'g2']), 3) // avg >= 90 and all played
    // Average 90 across 2 games if one is unplayed is impossible (>100), so check 3 games with 90+ but one unplayed:
    assert.equal(grammarStars({ g1: 100, g2: 100 }, ['g1', 'g2', 'g3']), 1) // avg = 66.7
  })

  it('builds URL-safe slugs with level suffix and strips diacritics', () => {
    assert.equal(grammarSlug('Present Perfect & Past Simple', 'B1'), 'present-perfect-past-simple-b1')
    assert.equal(grammarSlug('Café & Résumé!', 'A2'), 'cafe-resume-a2')
    assert.equal(grammarSlug('   ', 'C1'), 'topic-c1')
  })

  it('maps grammar question types to icons with sensible fallbacks', () => {
    assert.equal(grammarGameIcon('SENTENCE_BUILD'), 'i-lucide-blocks')
    assert.equal(grammarGameIcon('ERROR_SPOT'), 'i-lucide-search-x')
    assert.equal(grammarGameIcon('ORDER'), 'i-lucide-arrow-up-down')
    assert.equal(grammarGameIcon(null), 'i-lucide-puzzle')
  })

  it('relabels shuffled choices A, B, C… and maps letters both ways', () => {
    const opts = [{ key: 'A', text: 'go' }, { key: 'B', text: 'goes' }, { key: 'C', text: 'going' }]
    const r = relabelChoices(opts, () => 0) // Fisher–Yates with 0 → B, C, A
    assert.deepEqual(r.options.map(o => o.key), ['A', 'B', 'C'])
    assert.deepEqual(r.options.map(o => o.text), ['goes', 'going', 'go'])
    for (const o of r.options) {
      // A shown letter leads back to the stored option with the same text.
      assert.equal(opts.find(x => x.key === r.toOriginal[o.key])!.text, o.text)
      assert.equal(r.toShown[r.toOriginal[o.key]!], o.key)
    }
  })

  it('shuffles without losing or duplicating items', () => {
    const items = [1, 2, 3, 4, 5, 6]
    assert.deepEqual([...grammarShuffle(items)].sort(), items)
    assert.deepEqual(items, [1, 2, 3, 4, 5, 6]) // input untouched
  })

  it('finds the wrong word only when it appears exactly once', () => {
    assert.equal(errorWordIndex(['She', 'have', 'lived', 'here.'], 'have'), 1)
    assert.equal(errorWordIndex(['He', 'go', 'to', 'school,'], 'School'), 3)
    assert.equal(errorWordIndex(['It', 'is', 'what', 'it', 'is.'], 'is'), -1) // twice: ambiguous
    assert.equal(errorWordIndex(['I', 'am', 'here'], 'was'), -1)
    assert.equal(errorWordIndex(['I', 'am'], '  '), -1)
  })

  it('makes sentence tiles without the giveaway full stop', () => {
    assert.deepEqual(sentenceTiles(' She has lived here since 2019. '), ['She', 'has', 'lived', 'here', 'since', '2019'])
    assert.deepEqual(sentenceTiles('Have you ever been to Samarkand?'), ['Have', 'you', 'ever', 'been', 'to', 'Samarkand'])
    assert.deepEqual(sentenceTiles('Mr. Smith, come in!'), ['Mr.', 'Smith,', 'come', 'in'])
  })

  it('accepts alternative orders only when they use the same words', () => {
    assert.equal(sameWords('I usually get up at 7.', 'At 7 I usually get up'), true)
    assert.equal(sameWords('I usually get up at 7.', 'I get up at 7.'), false)
    assert.equal(sameWords('I go', 'I go go'), false)
    assert.equal(sameWords('', ''), false)
  })

  it('preserves grammar form tables in sanitizeRichText while stripping scripts', () => {
    const raw = '<h3>Form</h3><table><thead><tr><th>Form</th><th>Example</th></tr></thead><tbody><tr><td>Positive</td><td><strong>works</strong><script>alert(1)</script></td></tr></tbody></table>'
    const clean = sanitizeRichText(raw)
    assert.ok(clean.includes('<table>'))
    assert.ok(clean.includes('<thead>'))
    assert.ok(clean.includes('<tr><th>Form</th><th>Example</th></tr>'))
    assert.ok(clean.includes('<td>Positive</td>'))
    assert.ok(!clean.includes('<script>'))
    assert.ok(!clean.includes('alert(1)'))
  })
})
