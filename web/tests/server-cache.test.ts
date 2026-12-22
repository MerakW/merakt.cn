import test from 'node:test'
import assert from 'node:assert/strict'
import { createMemoryCache } from '../src/lib/server-cache'

test('memory cache caches reads until TTL expires and deduplicates concurrent loads', async () => {
  const cache = createMemoryCache({ maxEntries: 3 })
  let calls = 0

  const [a, b] = await Promise.all([
    cache.read('site:k1', 1000, async () => {
      calls += 1
      return { value: calls }
    }, 100),
    cache.read('site:k1', 1000, async () => {
      calls += 1
      return { value: calls }
    }, 100),
  ])

  assert.equal(calls, 1)
  assert.deepEqual(a, { value: 1 })
  assert.deepEqual(b, { value: 1 })

  const hit = await cache.read('site:k1', 1000, async () => {
    calls += 1
    return { value: calls }
  }, 500)
  assert.equal(calls, 1)
  assert.deepEqual(hit, { value: 1 })

  const expired = await cache.read('site:k1', 1000, async () => {
    calls += 1
    return { value: calls }
  }, Date.now() + 2000)
  assert.equal(calls, 2)
  assert.deepEqual(expired, { value: 2 })
})

test('memory cache supports prefix invalidation and bounded eviction', async () => {
  const cache = createMemoryCache({ maxEntries: 2 })
  await cache.read('site:a', 60_000, async () => 'A')
  await cache.read('other:b', 60_000, async () => 'B')
  await cache.read('site:c', 60_000, async () => 'C')
  assert.equal(cache.size(), 2)

  cache.invalidate('site:')
  assert.equal(cache.size(), 1)
})
