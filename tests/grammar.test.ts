import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { grammarGameIcon, grammarSlug, grammarStars } from '../shared/utils/grammar'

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
})
