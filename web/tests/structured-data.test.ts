import test from 'node:test'
import assert from 'node:assert/strict'
import { blogPostingJsonLd, personJsonLd, serializeJsonLd, websiteJsonLd } from '../src/lib/structured-data'

test('structured data builders produce valid schema.org payloads and escape HTML brackets', () => {
  const site = websiteJsonLd('https://merakt.cn')
  assert.equal(site['@type'], 'WebSite')
  assert.equal(site.url, 'https://merakt.cn')

  const person = personJsonLd('https://merakt.cn')
  assert.equal(person['@type'], 'Person')
  assert.equal(person.name, 'Merak')

  const post = blogPostingJsonLd({
    origin: 'https://merakt.cn',
    slug: 'hello-world',
    title: 'Hello </script><script>alert(1)</script>',
    description: 'Intro',
    datePublished: '2026-10-10T00:00:00Z',
    image: 'https://merakt.cn/og.png',
    category: '技术',
    inLanguage: 'zh-CN',
  })
  assert.equal(post['@type'], 'BlogPosting')
  assert.equal(post.articleSection, '技术')

  const serialized = serializeJsonLd(post)
  assert.doesNotMatch(serialized, /<\/script>/)
  assert.match(serialized, /\\u003c\/script>/)
})
