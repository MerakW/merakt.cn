export type MemoryCacheOptions = {
  maxEntries?: number
  bypass?: boolean
}

type CacheEntry<T> = {
  value: T
  expiresAt: number
}

export function createMemoryCache(options: MemoryCacheOptions = {}) {
  const maxEntries = Math.max(1, options.maxEntries ?? 64)
  const store = new Map<string, CacheEntry<unknown>>()
  const inFlight = new Map<string, Promise<unknown>>()

  function pruneExpired(now: number) {
    for (const [key, entry] of store) {
      if (entry.expiresAt <= now) store.delete(key)
    }
    while (store.size >= maxEntries) {
      const oldest = store.keys().next().value
      if (oldest === undefined) break
      store.delete(oldest)
    }
  }

  async function read<T>(
    key: string,
    ttlMs: number,
    loader: () => Promise<T>,
    now = Date.now(),
  ): Promise<T> {
    if (options.bypass || ttlMs <= 0) {
      return loader()
    }
    const hit = store.get(key)
    if (hit && hit.expiresAt > now) {
      return hit.value as T
    }
    if (hit) store.delete(key)

    const pending = inFlight.get(key)
    if (pending) return pending as Promise<T>

    const promise = (async () => {
      try {
        const value = await loader()
        const settledAt = Date.now()
        pruneExpired(settledAt)
        store.set(key, { value, expiresAt: settledAt + ttlMs })
        return value
      } finally {
        inFlight.delete(key)
      }
    })()

    inFlight.set(key, promise)
    return promise
  }

  function invalidate(prefix?: string) {
    if (!prefix) {
      store.clear()
      return
    }
    for (const key of store.keys()) {
      if (key.startsWith(prefix)) store.delete(key)
    }
  }

  function size() {
    return store.size
  }

  return { read, invalidate, size }
}

// Route bundles and Payload write hooks must use the same public cache and invalidations.
const host = globalThis as typeof globalThis & { merakSiteCache?: ReturnType<typeof createMemoryCache> }
const siteCache = host.merakSiteCache ??= createMemoryCache({
  maxEntries: 64,
  bypass: process.env.NODE_ENV === 'test' || process.env.MERAK_DISABLE_CACHE === '1',
})

export function readThroughCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<T> {
  return siteCache.read(key, ttlMs, loader)
}

export function invalidateSiteCache(prefix?: string) {
  siteCache.invalidate(prefix)
}
