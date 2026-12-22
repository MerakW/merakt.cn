import test from 'node:test'
import assert from 'node:assert/strict'
import { createHeadingIdAllocator, extractCodeText, extractHeadings } from '../src/lib/blog-rich-text'

test('extractHeadings builds stable unique IDs for mixed CJK/English headings', () => {
  const doc = {
    root: {
      type: 'root',
      children: [
        { type: 'heading', tag: 'h1', children: [{ type: 'text', text: 'Ignored H1' }] },
        { type: 'heading', tag: 'h2', children: [{ type: 'text', text: 'Setup & Architecture' }] },
        { type: 'heading', tag: 'h3', children: [{ type: 'text', text: 'Setup & Architecture' }] },
        { type: 'heading', tag: 'h2', children: [{ type: 'text', text: '杭州起飞' }] },
        { type: 'paragraph', children: [{ type: 'text', text: 'Body text' }] },
      ],
    },
  }

  const headings = extractHeadings(doc)
  assert.deepEqual(headings, [
    { id: 'sec-1-setup-architecture', text: 'Setup & Architecture', level: 2 },
    { id: 'sec-2-setup-architecture', text: 'Setup & Architecture', level: 3 },
    { id: 'sec-3', text: '杭州起飞', level: 2 },
  ])

  const alloc = createHeadingIdAllocator()
  assert.equal(alloc('Intro'), 'sec-1-intro')
  assert.equal(alloc('Intro'), 'sec-2-intro')
})

test('extractCodeText collects lines, tabs, and language from Lexical code nodes', () => {
  const node = {
    type: 'code',
    language: 'typescript',
    children: [
      { type: 'code-highlight', text: 'const x = 1' },
      { type: 'linebreak' },
      { type: 'tab' },
      { type: 'code-highlight', text: 'console.log(x)' },
      { type: 'linebreak' },
    ],
  }
  assert.deepEqual(extractCodeText(node), {
    code: 'const x = 1\n\tconsole.log(x)',
    language: 'typescript',
  })
})
