import { clientIP, createRateLimiter } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const limited = createRateLimiter(2000)

export async function GET(request: Request) {
  const ip = clientIP(request.headers)
  const now = Date.now()
  if (limited('map-tile:global', 600, 60_000, now) || limited(`map-tile:ip:${ip}`, 120, 60_000, now)) {
    return new Response('Too many tile requests', { status: 429 })
  }

  const { searchParams } = new URL(request.url)
  const z = Number.parseInt(searchParams.get('z') || '', 10)
  const x = Number.parseInt(searchParams.get('x') || '', 10)
  const y = Number.parseInt(searchParams.get('y') || '', 10)
  const theme = searchParams.get('theme') === 'dark' ? 'dark' : 'light'

  if (!Number.isInteger(z) || z < 5 || z > 13) {
    return new Response('Invalid zoom', { status: 400 })
  }
  const max = 2 ** z
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= max || y < 0 || y >= max) {
    return new Response('Invalid tile coordinates', { status: 400 })
  }

  const apiKey = process.env.CARTO_API_KEY?.trim()
  const variant = theme === 'dark' ? 'dark_all' : 'rastertiles/voyager'
  const upstreamUrl = apiKey
    ? `https://basemaps.cartocdn.com/${variant}/${z}/${x}/${y}@2x.png?key=${encodeURIComponent(apiKey)}`
    : `https://tile.openstreetmap.org/${z}/${x}/${y}.png`

  try {
    const res = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'Merakt.cn-Paddock/1.0 (+https://merakt.cn/merak)',
        Accept: 'image/png,image/*;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) {
      return new Response('Upstream tile error', { status: 502 })
    }
    const bytes = await res.arrayBuffer()
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': res.headers.get('content-type') || 'image/png',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    })
  } catch {
    return new Response('Tile fetch timeout', { status: 504 })
  }
}
