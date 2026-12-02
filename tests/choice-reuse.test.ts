import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { choicesReusable } from '../shared/utils/choice-reuse'

describe('shared/utils/choice-reuse', () => {
  it('uses each choice once when there are spare choices and the task says nothing', () => {
    // "Choose FIVE answers from the box" — 9 letters for 5 questions (the listening screenshot case).
    assert.equal(choicesReusable({ instruction: 'What does the speaker say about each book? Choose FIVE answers from the box.', optionCount: 9, questionCount: 5 }), false)
    assert.equal(choicesReusable({ instruction: 'Decide which statement matches each text. There are two extra statements.', optionCount: 10, questionCount: 8 }), false)
  })

  it('lets a choice repeat when the instruction says so, in English, Uzbek or Russian', () => {
    assert.equal(choicesReusable({ instruction: '<p>NB You may use any letter <strong>more than once</strong>.</p>', optionCount: 5, questionCount: 5 }), true)
    assert.equal(choicesReusable({ instruction: 'Harflardan bir martadan ko‘p foydalanish mumkin.', optionCount: 6, questionCount: 4 }), true)
    assert.equal(choicesReusable({ instruction: 'Буквы можно использовать более одного раза.', optionCount: 6, questionCount: 4 }), true)
  })

  it('lets a choice repeat when there are fewer choices than questions', () => {
    assert.equal(choicesReusable({ instruction: 'Match each statement with the correct option, A, B or C.', optionCount: 3, questionCount: 6 }), true)
  })

  it('follows the test’s own setting first, and "only once" over the count', () => {
    assert.equal(choicesReusable({ reuse: true, instruction: '', optionCount: 9, questionCount: 5 }), true)
    assert.equal(choicesReusable({ reuse: false, instruction: 'You may use any letter more than once.', optionCount: 3, questionCount: 6 }), false)
    assert.equal(choicesReusable({ instruction: 'Each letter may be used only once.', optionCount: 3, questionCount: 6 }), false)
  })

  it('in Listening: each letter once with spare letters, repeated with too few', () => {
    assert.equal(choicesReusable({ type: 'MATCHING_FEATURES', skill: 'LISTENING', instruction: 'Choose FIVE answers from the box.', optionCount: 9, questionCount: 5 }), false)
    assert.equal(choicesReusable({ type: 'MATCHING_FEATURES', skill: 'LISTENING', instruction: 'Write the correct letter, A, B or C.', optionCount: 3, questionCount: 6 }), true)
  })
})
