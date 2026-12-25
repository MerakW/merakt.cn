import { publicTelemetry } from '@/lib/public-telemetry'
import { clientIP, createRateLimiter } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const REFRESH_COOLDOWN_MS = 60_000
const limited = createRateLimiter(1000)
let lastRefreshAt = 0

function tooManyRequests() {
  return Response.json(
    { error: 'Too many BOINC telemetry requests. Please retry shortly.' },
    { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
  )
}

export async function GET(request: Request) {
  const ip = clientIP(request.headers)
  const now = Date.now()
  if (limited('boinc:global', 180, 60_000, now) || limited(`boinc:ip:${ip}`, 30, 60_000, now)) {
    return tooManyRequests()
  }

  const { searchParams } = new URL(request.url)
  let refresh = searchParams.get('refresh') === '1'
  if (refresh) {
    if (limited(`boinc:refresh:${ip}`, 4, 60_000, now)) {
      return tooManyRequests()
    }
    if (now - lastRefreshAt < REFRESH_COOLDOWN_MS) {
      refresh = false
    } else {
      lastRefreshAt = now
    }
  }

  const payload = refresh ? await publicTelemetry.boinc.refresh() : publicTelemetry.boinc.read()
  return Response.json(payload, {
    headers: {
      'Cache-Control': refresh || payload.status === 'unavailable'
        ? 'no-store'
        : 'public, max-age=120, stale-while-revalidate=300',
    },
  })
}
