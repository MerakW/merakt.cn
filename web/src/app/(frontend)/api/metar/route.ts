import { DEFAULT_WEATHER_STATION, fetchAviationWeather, normalizeIcao } from '@/lib/aviation-weather'
import { publicTelemetry } from '@/lib/public-telemetry'
import { clientIP, createRateLimiter } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const REFRESH_COOLDOWN_MS = 60_000
const MAX_REFRESH_STATIONS = 128
const limited = createRateLimiter(2000)
const stationRefreshedAt = new Map<string, number>()

function tooManyRequests() {
  return Response.json(
    { error: 'Too many weather requests. Please retry shortly.' },
    { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
  )
}

export async function GET(request: Request) {
  const ip = clientIP(request.headers)
  const now = Date.now()
  if (limited('metar:global', 300, 60_000, now) || limited(`metar:ip:${ip}`, 60, 60_000, now)) {
    return tooManyRequests()
  }

  const { searchParams } = new URL(request.url)
  const rawStation = searchParams.get('station')
  const normalizedStation = rawStation ? normalizeIcao(rawStation) : DEFAULT_WEATHER_STATION
  if (rawStation && !normalizedStation) {
    return Response.json(
      { error: 'Invalid ICAO station code. Expected 4-letter identifier (e.g. ZSHC, KJFK).' },
      { status: 400 },
    )
  }

  const includeTaf = searchParams.get('taf') === '1'
  const includeAtis = searchParams.get('atis') === '1'
  let refresh = searchParams.get('refresh') === '1'
  if (refresh) {
    if (limited(`metar:refresh:${ip}`, 4, 60_000, now)) {
      return tooManyRequests()
    }
    const stationKey = normalizedStation!
    const lastRefresh = stationRefreshedAt.get(stationKey)
    if (lastRefresh !== undefined && now - lastRefresh < REFRESH_COOLDOWN_MS) {
      refresh = false
    } else {
      if (!stationRefreshedAt.has(stationKey) && stationRefreshedAt.size >= MAX_REFRESH_STATIONS) {
        for (const [key, at] of stationRefreshedAt) {
          if (now - at >= REFRESH_COOLDOWN_MS) stationRefreshedAt.delete(key)
        }
        while (stationRefreshedAt.size >= MAX_REFRESH_STATIONS) {
          const oldest = stationRefreshedAt.keys().next().value
          if (oldest === undefined) break
          stationRefreshedAt.delete(oldest)
        }
      }
      stationRefreshedAt.delete(stationKey)
      stationRefreshedAt.set(stationKey, now)
    }
  }

  const basicWeather = normalizedStation === DEFAULT_WEATHER_STATION && !includeTaf && !includeAtis
  const payload = basicWeather
    ? (refresh ? await publicTelemetry.weather.refresh() : publicTelemetry.weather.read())
    : await fetchAviationWeather({ station: rawStation, includeTaf, includeAtis, refresh })

  return Response.json(payload, {
    headers: {
      'Cache-Control': refresh || payload.source !== 'aviationweather.gov'
        ? 'no-store'
        : 'public, max-age=60, stale-while-revalidate=240',
    },
  })
}
