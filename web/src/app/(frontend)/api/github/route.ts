import { fetchGitHubProfile } from '@/lib/github-profile'
import { clientIP, createRateLimiter } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const limited = createRateLimiter(1000)

export async function GET(request: Request) {
  const ip = clientIP(request.headers)
  const now = Date.now()
  if (limited('github:global', 120, 60_000, now) || limited(`github:ip:${ip}`, 20, 60_000, now)) {
    return Response.json(
      { error: 'Too many GitHub telemetry requests.' },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
    )
  }

  const payload = await fetchGitHubProfile()
  return Response.json(payload, {
    headers: {
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  })
}
