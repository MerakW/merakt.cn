import { fetchAviationWeather, normalizeIcao } from '@/lib/aviation-weather'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const rawStation = searchParams.get('station')
  if (rawStation && !normalizeIcao(rawStation)) {
    return Response.json(
      { error: 'Invalid ICAO station code. Expected 4-letter identifier (e.g. ZSHC, KJFK).' },
      { status: 400 },
    )
  }

  const includeTaf = searchParams.get('taf') === '1'
  const includeAtis = searchParams.get('atis') === '1'
  const refresh = searchParams.get('refresh') === '1'

  const payload = await fetchAviationWeather({
    station: rawStation,
    includeTaf,
    includeAtis,
    refresh,
  })

  return Response.json(payload, {
    headers: {
      'Cache-Control': refresh
        ? 'no-store'
        : 'public, max-age=60, stale-while-revalidate=240',
    },
  })
}
