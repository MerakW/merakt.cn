import { publicTelemetry } from '@/lib/public-telemetry'
import { clientIP, createRateLimiter } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const limited = createRateLimiter(1000)

export async function GET(request: Request) {
  const ip = clientIP(request.headers)
  const now = Date.now()
  if (limited('paddock-status:global', 180, 60_000, now) || limited(`paddock-status:ip:${ip}`, 30, 60_000, now)) {
    return Response.json(
      { error: 'Too many status requests.' },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
    )
  }

  const payload = publicTelemetry.status.read()
  return Response.json(payload, {
    headers: {
      'Cache-Control': payload.overall === 'unavailable' ? 'no-store' : 'public, max-age=60, stale-while-revalidate=180',
    },
  })
}
