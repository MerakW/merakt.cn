import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRssXml } from '../src/lib/rss'

test('buildRssXml escapes XML attributes, preserves CDATA safely, and renders enclosures', () => {
  const xml = buildRssXml({
    origin: 'https://merakt.cn/',
    title: 'Merak & Paddock <Test>',
    description: 'Flights & logs',
    now: new Date('2026-12-09T00:00:00Z'),
    items: [
      {
        title: 'A350 & B77W <Notes>',
        link: 'https://merakt.cn/blog/a350',
        pubDate: '2026-12-08T12:00:00Z',
        description: 'Line 1 ]]> Line 2',
        category: '航空',
        enclosureUrl: 'https://merakt.cn/api/media/file/cover.webp',
      },
    ],
  })

  assert.match(xml, /<rss version="2.0" xmlns:atom="http:\/\/www\.w3\.org\/2005\/Atom">/)
  assert.match(xml, /<atom:link href="https:\/\/merakt\.cn\/feed\.xml" rel="self" type="application\/rss\+xml"\/>/)
  assert.match(xml, /<title>Merak &amp; Paddock &lt;Test&gt;<\/title>/)
  assert.match(xml, /<title>A350 &amp; B77W &lt;Notes&gt;<\/title>/)
  assert.match(xml, /<category>航空<\/category>/)
  assert.match(xml, /\]\]\]\]><!\[CDATA\[>/)
  assert.match(xml, /<enclosure url="https:\/\/merakt\.cn\/api\/media\/file\/cover\.webp" type="image\/webp" length="0"\/>/)
})

test('buildRssXml handles empty items list cleanly', () => {
  const xml = buildRssXml({
    origin: 'https://merakt.cn',
    title: 'Merak',
    description: 'Empty',
    now: new Date('2026-12-09T00:00:00Z'),
    items: [],
  })
  assert.match(xml, /<lastBuildDate>Wed, 09 Dec 2026 00:00:00 GMT<\/lastBuildDate>/)
  assert.doesNotMatch(xml, /<item>/)
})
