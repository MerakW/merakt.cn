import { clientIP, createRateLimiter } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const limited = createRateLimiter(2000)

async function fetchTile(url: string, timeoutMs: number): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Merakt.cn-Paddock/1.0 (+https://merakt.cn/merak)',
        Accept: 'image/png,image/*;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const bytes = await res.arrayBuffer()
    if (bytes.byteLength < 100) return null
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': res.headers.get('content-type') || 'image/png',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    })
  } catch {
    return null
  }
}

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
  const shard = ((Math.abs(x + y) % 4) + 1) as 1 | 2 | 3 | 4

  // 1. Prefer Carto @2x when CARTO_API_KEY is configured
  if (apiKey) {
    const cartoUrl = `https://basemaps.cartocdn.com/${variant}/${z}/${x}/${y}@2x.png?key=${encodeURIComponent(apiKey)}`
    const cartoRes = await fetchTile(cartoUrl, 7500)
    if (cartoRes) return cartoRes
  }

  // 2. Reliable fast fallback reachable from mainland China servers (AutoNavi)
  const amapUrl = `https://webrd0${shard}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x=${x}&y=${y}&z=${z}`
  const amapRes = await fetchTile(amapUrl, 6000)
  if (amapRes) return amapRes

  // 3. Global OSM fallback
  const osmRes = await fetchTile(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, 6000)
  if (osmRes) return osmRes

  return new Response('Upstream tile unavailable', { status: 504 })
}
