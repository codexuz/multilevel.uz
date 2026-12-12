import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tutorAllowance, tutorMarkdown, tutorTitle } from '../shared/utils/tutor'

test('allowance: five times more with Premium, never negative', () => {
  assert.equal(tutorAllowance(20, false), 20)
  assert.equal(tutorAllowance(20, true), 100)
  assert.equal(tutorAllowance(-3, true), 0)
})

test('title: one line, at most 60 characters', () => {
  assert.equal(tutorTitle('  Plan my\n week  '), 'Plan my week')
  const long = tutorTitle('word '.repeat(30))
  assert.ok(long.length <= 60 && long.endsWith('…'))
  assert.equal(tutorTitle('   '), 'New chat')
})

test('markdown: the small set it draws', () => {
  assert.equal(tutorMarkdown('**Key:** `call`'), '<p><strong>Key:</strong> <code>call</code></p>')
  assert.equal(tutorMarkdown('- one\n- two'), '<ul><li>one</li><li>two</li></ul>')
  assert.equal(tutorMarkdown('1. first\n2. second'), '<ol><li>first</li><li>second</li></ol>')
  assert.match(tutorMarkdown('## Tip\nRead *twice*'), /<h4>Tip<\/h4><p>Read <em>twice<\/em><\/p>/)
  assert.match(tutorMarkdown('> quoted'), /<blockquote>quoted<\/blockquote>/)
})

test('markdown: what the model writes never becomes markup', () => {
  const html = tutorMarkdown('<img src=x onerror=alert(1)> **<b>x</b>** [a](javascript:alert(1))')
  assert.ok(!html.includes('<img') && !html.includes('<b>'))
  assert.ok(html.includes('&lt;img'))
  assert.ok(!html.includes('href'))
})
