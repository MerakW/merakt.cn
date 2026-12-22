import test from 'node:test'
import assert from 'node:assert/strict'
import { rankSearchResults, type SearchCandidate } from '../src/lib/search-rank'

test('rankSearchResults matches multi-token queries case-insensitively and limits per kind', () => {
  const candidates: SearchCandidate[] = [
    { kind: 'post', id: 'p1', title: 'Hangzhou Airport Notes', subtitle: 'ZSHC review', href: '/blog/hgh', keywords: 'hgh hangzhou' },
    { kind: 'post', id: 'p2', title: 'Random Life Update', subtitle: 'Passing through HGH', href: '/blog/life', keywords: 'hgh' },
    { kind: 'flight', id: 'f1', title: 'CA1701 · HGH → PEK', subtitle: 'Hangzhou → Beijing', href: '/flights?flight=1', keywords: 'hgh pek a350' },
    { kind: 'album', id: 'a1', title: 'Fursuit Friday HGH', subtitle: 'West Lake', href: '/fursuitfriday?album=ff1', keywords: 'hgh fursuit' },
    { kind: 'trip', id: 't1', title: 'Tokyo Autumn', subtitle: 'HGH → HND', href: '/trips/tokyo', keywords: 'tokyo hgh hnd' },
  ]

  const hits = rankSearchResults('hangzhou', candidates)
  assert.equal(hits.length, 2)
  assert.equal(hits[0].id, 'p1')

  const hghHits = rankSearchResults('hgh', candidates)
  assert.equal(hghHits.length, 5)
  assert.ok(hghHits[0].id === 'f1' || hghHits[0].id === 'a1')

  const multi = rankSearchResults('hgh a350', candidates)
  assert.equal(multi.length, 1)
  assert.equal(multi[0].id, 'f1')

  assert.deepEqual(rankSearchResults('   ', candidates), [])
})
