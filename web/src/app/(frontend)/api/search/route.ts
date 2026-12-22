import type { Locale } from '@/lib/i18n/core'
import { clientIP, createRateLimiter } from '@/lib/rate-limit'
import { normalizeSearchQuery, searchSiteContent } from '@/lib/site-search'

export const dynamic = 'force-dynamic'

const limited = createRateLimiter(2000)

export async function GET(request: Request) {
  const ip = clientIP(request.headers)
  const now = Date.now()
  if (limited('search:global', 300, 60_000, now) || limited(`search:ip:${ip}`, 60, 60_000, now)) {
    return Response.json(
      { error: 'Too many search requests. Please retry shortly.' },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
    )
  }

  const { searchParams } = new URL(request.url)
  const q = normalizeSearchQuery(searchParams.get('q') || '')
  if (!q) {
    return Response.json({ error: 'Query parameter q is required.' }, { status: 400 })
  }
  const rawLocale = searchParams.get('locale')
  const locale: Locale = rawLocale === 'en' ? 'en' : 'zh-CN'

  const results = await searchSiteContent(q, locale)
  return Response.json(
    { query: q, total: results.length, results },
    { headers: { 'Cache-Control': 'private, max-age=30' } },
  )
}
