/** Extract client IP without trusting spoofable CDN headers unless explicitly enabled. */
export function clientIP(headers: Pick<Headers, 'get'>, trustCf = process.env.TRUST_CF_IP === '1'): string {
  if (trustCf) {
    const cf = headers.get('cf-connecting-ip')?.trim()
    if (cf) return cf
  }
  const real = headers.get('x-real-ip')?.trim()
  if (real) return real
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded
  return 'local'
}

/** Bounded sliding-window rate limiter that prunes expired buckets instead of wiping active ones. */
export function createRateLimiter(maxBuckets = 5000) {
  const windows = new Map<string, { times: number[]; span: number }>()
  return function limited(bucket: string, max: number, span = 60_000, now = Date.now()): boolean {
    const existing = windows.get(bucket)
    const times = existing?.times || []
    while (times.length && times[0] < now - span) times.shift()
    if (!existing && windows.size >= maxBuckets) {
      for (const [key, entry] of windows) {
        if (!entry.times.length || entry.times[entry.times.length - 1] < now - entry.span) {
          windows.delete(key)
        }
      }
      while (windows.size >= maxBuckets) {
        const oldest = windows.keys().next().value
        if (oldest === undefined) break
        windows.delete(oldest)
      }
    }
    if (times.length >= max) {
      windows.delete(bucket)
      windows.set(bucket, { times, span })
      return true
    }
    times.push(now)
    windows.delete(bucket)
    windows.set(bucket, { times, span })
    return false
  }
}
