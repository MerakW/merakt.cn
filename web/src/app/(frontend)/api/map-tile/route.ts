import { clientIP, createRateLimiter } from '@/lib/rate-limit'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const dynamic = 'force-dynamic'

const limited = createRateLimiter(2000)

type TileSource = 'carto' | 'amap' | 'osm'
type CachedTile = {
  bytes: Uint8Array
  contentType: string
  source: TileSource
  expiresAt: number
}

const MEM_MAX_ENTRIES = 160
const FREQUENT_TTL_MS = 14 * 24 * 60 * 60 * 1000 // 14 days (memory + disk) for frequent hubs
const STANDARD_TTL_MS = 2 * 60 * 60 * 1000 // 2 hours (memory only) for other locations
const FALLBACK_TTL_MS = 30 * 60 * 1000 // 30 min for fallback tiles so primary can recover
const DISK_CACHE_DIR = path.join(os.tmpdir(), 'merak-map-tiles')

// Frequent hubs eligible for long-term (14d + disk + CDN) caching
const FREQUENT_HUBS: ReadonlyArray<readonly [number, number]> = [
  [30.2295, 120.4344], // 杭州 HGH
  [31.1979, 121.3363], // 上海 SHA
  [31.1434, 121.8052], // 上海 PVG
  [40.0799, 116.6031], // 北京 PEK
  [35.6762, 139.6503], // 东京 HND/市中心
  [35.7647, 140.3864], // 东京 NRT
  [22.3089, 113.9146], // 香港 HKG
  [1.3502, 103.9944], // 新加坡 SIN
]

function isFrequentTile(z: number, x: number, y: number): boolean {
  const n = 2 ** z
  for (const [lat, lon] of FREQUENT_HUBS) {
    const tx = Math.floor(((lon + 180) / 360) * n)
    const latRad = (lat * Math.PI) / 180
    const ty = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
    if (Math.abs(x - tx) <= 2 && Math.abs(y - ty) <= 2) return true
  }
  return false
}

const memCache = new Map<string, CachedTile>()
const inFlight = new Map<string, Promise<CachedTile | null>>()

function setMemCache(key: string, entry: CachedTile) {
  if (memCache.has(key)) memCache.delete(key)
  memCache.set(key, entry)
  while (memCache.size > MEM_MAX_ENTRIES) {
    const oldest = memCache.keys().next().value
    if (oldest === undefined) break
    memCache.delete(oldest)
  }
}

async function readDiskTile(key: string, now: number): Promise<CachedTile | null> {
  try {
    const filePath = path.join(DISK_CACHE_DIR, `${key}.png`)
    const info = await stat(filePath)
    if (now - info.mtimeMs > FREQUENT_TTL_MS) return null
    const buf = await readFile(filePath)
    if (buf.byteLength < 100) return null
    return {
      bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      contentType: 'image/png',
      source: 'carto',
      expiresAt: info.mtimeMs + FREQUENT_TTL_MS,
    }
  } catch {
    return null
  }
}

async function writeDiskTile(key: string, bytes: Uint8Array): Promise<void> {
  try {
    await mkdir(DISK_CACHE_DIR, { recursive: true })
    const filePath = path.join(DISK_CACHE_DIR, `${key}.png`)
    await writeFile(filePath, bytes)
  } catch {
    // Ignore disk cache write errors (e.g. read-only FS)
  }
}

async function fetchTileBytes(
  url: string,
  timeoutMs: number,
  source: TileSource,
  frequent: boolean,
): Promise<CachedTile | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Merakt.cn-Paddock/1.0 (+https://merakt.cn/merak)',
        Accept: 'image/png,image/*;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const ab = await res.arrayBuffer()
    if (ab.byteLength < 100) return null
    const ttl = source === 'carto' ? (frequent ? FREQUENT_TTL_MS : STANDARD_TTL_MS) : FALLBACK_TTL_MS
    return {
      bytes: new Uint8Array(ab),
      contentType: res.headers.get('content-type') || 'image/png',
      source,
      expiresAt: Date.now() + ttl,
    }
  } catch {
    return null
  }
}

function buildTileResponse(
  tile: CachedTile,
  etag: string,
  cacheStatus: 'HIT-MEM' | 'HIT-DISK' | 'MISS',
  frequent: boolean,
): Response {
  const isLongTerm = tile.source === 'carto' && frequent
  const maxAge = isLongTerm ? 604800 : tile.source === 'carto' ? 3600 : 1800
  const sMaxAge = isLongTerm ? 2592000 : tile.source === 'carto' ? 7200 : 1800
  const swr = isLongTerm ? 2592000 : 86400
  return new Response(new Uint8Array(tile.bytes), {
    status: 200,
    headers: {
      'Content-Type': tile.contentType,
      ETag: etag,
      'Cache-Control': `public, max-age=${maxAge}, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
      'X-Tile-Cache': cacheStatus,
      'X-Tile-Tier': frequent ? 'frequent' : 'standard',
      'X-Tile-Source': tile.source,
    },
  })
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

  const frequent = isFrequentTile(z, x, y)
  const apiKey = process.env.CARTO_API_KEY?.trim()
  const keyPrefix = apiKey ? 'carto' : 'fallback'
  const cacheKey = `${keyPrefix}-${theme}-${z}-${x}-${y}`
  const etag = `"${cacheKey}"`

  // Conditional request fast-path (0 upstream calls, 0 bytes transferred)
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        'Cache-Control': frequent
          ? 'public, max-age=604800, s-maxage=2592000, stale-while-revalidate=2592000'
          : 'public, max-age=3600, s-maxage=7200, stale-while-revalidate=86400',
        'X-Tile-Cache': 'HIT-304',
        'X-Tile-Tier': frequent ? 'frequent' : 'standard',
      },
    })
  }

  // 1. In-memory LRU cache
  const memHit = memCache.get(cacheKey)
  if (memHit && memHit.expiresAt > now) {
    return buildTileResponse(memHit, etag, 'HIT-MEM', frequent)
  }
  if (memHit) memCache.delete(cacheKey)

  // 2. Persistent disk cache (only for frequent hubs)
  if (frequent) {
    const diskHit = await readDiskTile(cacheKey, now)
    if (diskHit) {
      setMemCache(cacheKey, diskHit)
      return buildTileResponse(diskHit, etag, 'HIT-DISK', true)
    }
  }

  // 3. Deduplicated upstream fetch (concurrent requests share one upstream call)
  let pending = inFlight.get(cacheKey)
  if (!pending) {
    const variant = theme === 'dark' ? 'dark_all' : 'rastertiles/voyager'
    const shard = ((Math.abs(x + y) % 4) + 1) as 1 | 2 | 3 | 4

    pending = (async () => {
      try {
        if (apiKey) {
          const cartoUrl = `https://basemaps.cartocdn.com/${variant}/${z}/${x}/${y}@2x.png?key=${encodeURIComponent(apiKey)}`
          const cartoTile = await fetchTileBytes(cartoUrl, 7500, 'carto', frequent)
          if (cartoTile) {
            setMemCache(cacheKey, cartoTile)
            if (frequent) void writeDiskTile(cacheKey, cartoTile.bytes)
            return cartoTile
          }
        }

        const amapUrl = `https://webrd0${shard}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x=${x}&y=${y}&z=${z}`
        const amapTile = await fetchTileBytes(amapUrl, 6000, 'amap', frequent)
        if (amapTile) {
          setMemCache(cacheKey, amapTile)
          return amapTile
        }

        const osmTile = await fetchTileBytes(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, 6000, 'osm', frequent)
        if (osmTile) {
          setMemCache(cacheKey, osmTile)
          return osmTile
        }

        return null
      } finally {
        inFlight.delete(cacheKey)
      }
    })()

    inFlight.set(cacheKey, pending)
  }

  const fetched = await pending
  if (!fetched) {
    return new Response('Upstream tile unavailable', { status: 504 })
  }

  return buildTileResponse(fetched, etag, 'MISS', frequent)
}
