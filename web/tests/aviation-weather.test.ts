import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearAviationWeatherCache,
  DEFAULT_WEATHER_STATION,
  deriveAtisFromMetar,
  fetchAviationWeather,
  isFaaDatisStation,
  normalizeIcao,
  parseMetarSummary,
} from '../src/lib/aviation-weather'

test('normalizeIcao validates 4-character ICAO airport identifiers', () => {
  assert.equal(normalizeIcao('zshc'), 'ZSHC')
  assert.equal(normalizeIcao(' kjfk '), 'KJFK')
  assert.equal(normalizeIcao('ZS'), null)
  assert.equal(normalizeIcao('1234'), null)
  assert.equal(normalizeIcao('ZSHC1'), null)
  assert.equal(normalizeIcao(''), null)
  assert.equal(isFaaDatisStation('KJFK'), true)
  assert.equal(isFaaDatisStation('PANC'), true)
  assert.equal(isFaaDatisStation('PHNL'), true)
  assert.equal(isFaaDatisStation('TJSJ'), true)
  assert.equal(isFaaDatisStation('ZSHC'), false)
})

test('parseMetarSummary decodes metric and US altimeter METAR bulletins', () => {
  const zshc = parseMetarSummary('ZSHC 031300Z 06012G18KT 9999 FEW030 SCT060 21/14 Q1018 NOSIG')
  assert.equal(zshc.station, 'ZSHC')
  assert.equal(zshc.observedAt, '031300Z')
  assert.equal(zshc.wind, '060° 12G18 kt')
  assert.equal(zshc.windDirDeg, 60)
  assert.equal(zshc.visibility, '>=10 km')
  assert.equal(zshc.clouds, 'FEW030 SCT060')
  assert.equal(zshc.tempC, 21)
  assert.equal(zshc.dewpointC, 14)
  assert.equal(zshc.qnhHpa, 1018)
  assert.equal(zshc.flightCategory, 'VFR')

  const ifr = parseMetarSummary('KJFK 031251Z 24008KT 1SM -RA BR OVC006 M02/M04 A2992')
  assert.equal(ifr.station, 'KJFK')
  assert.equal(ifr.wind, '240° 8 kt')
  assert.equal(ifr.weather, '-RA BR')
  assert.equal(ifr.tempC, -2)
  assert.equal(ifr.dewpointC, -4)
  assert.equal(ifr.flightCategory, 'IFR')
})

test('deriveAtisFromMetar selects ZSHC runways from wind direction', () => {
  const east = deriveAtisFromMetar(
    'ZSHC',
    'ZSHC 031300Z 06010KT CAVOK 22/11 Q1016 NOSIG',
    undefined,
    Date.UTC(2026, 11, 3, 13, 0, 0),
  )
  assert.equal(east.source, 'derived-metar')
  assert.equal(east.label, 'DERIVED FROM LIVE METAR')
  assert.equal(east.frequency, '127.250 MHz')
  assert.equal(east.runways, '06 / 07')
  assert.ok(east.text.includes('ZSHC (HANGZHOU XIAOSHAN) ATIS INFO'))

  const west = deriveAtisFromMetar(
    'ZSHC',
    'ZSHC 031300Z 25012KT CAVOK 22/11 Q1016 NOSIG',
    undefined,
    Date.UTC(2026, 11, 3, 13, 0, 0),
  )
  assert.equal(west.runways, '24 / 25')
})

test('fetchAviationWeather defaults to ZSHC, caches responses, and supports FAA D-ATIS', async () => {
  clearAviationWeatherCache()
  const prevEnv = process.env.PIT_LANE_METAR
  delete process.env.PIT_LANE_METAR

  const calls: string[] = []
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url)
    calls.push(u)
    if (u.includes('/api/data/metar?ids=ZSHC')) {
      return new Response('ZSHC 031300Z 08008KT CAVOK 20/12 Q1017 NOSIG\n', { status: 200 })
    }
    if (u.includes('/api/data/taf?ids=ZSHC')) {
      return new Response('TAF ZSHC 031100Z 0312/0418 08006KT CAVOK', { status: 200 })
    }
    if (u.includes('/api/data/metar?ids=KJFK')) {
      return new Response('KJFK 031251Z 21010KT 10SM FEW050 15/06 A3005', { status: 200 })
    }
    if (u.includes('datis.clowd.io/api/KJFK')) {
      return new Response(
        JSON.stringify([
          {
            airport: 'KJFK',
            type: 'arr',
            code: 'K',
            datis: 'JFK ARR INFO K 1251Z. 21010KT 10SM. EXP ILS RWY 22L.',
          },
          {
            airport: 'KJFK',
            type: 'dep',
            code: 'K',
            datis: 'JFK DEP INFO K 1251Z. 21010KT. DEP RWY 22R.',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response('', { status: 404 })
  }) as typeof fetch

  try {
    const first = await fetchAviationWeather({
      includeTaf: true,
      includeAtis: true,
      fetchImpl: mockFetch,
      nowMs: 1_700_000_000_000,
    })
    assert.equal(first.station, DEFAULT_WEATHER_STATION)
    assert.equal(first.cached, false)
    assert.equal(first.offline, false)
    assert.equal(first.source, 'aviationweather.gov')
    assert.ok(first.metarRaw?.startsWith('ZSHC 031300Z'))
    assert.ok(first.tafRaw?.includes('TAF ZSHC'))
    assert.equal(first.atis?.source, 'derived-metar')
    assert.equal(calls.length, 2)

    const cached = await fetchAviationWeather({
      station: 'zshc',
      includeTaf: true,
      includeAtis: true,
      fetchImpl: mockFetch,
      nowMs: 1_700_000_060_000,
    })
    assert.equal(cached.cached, true)
    assert.equal(calls.length, 2)

    const refreshed = await fetchAviationWeather({
      station: 'ZSHC',
      refresh: true,
      fetchImpl: mockFetch,
      nowMs: 1_700_000_120_000,
    })
    assert.equal(refreshed.cached, false)
    assert.equal(calls.length, 3)

    const jfk = await fetchAviationWeather({
      station: 'KJFK',
      includeAtis: true,
      fetchImpl: mockFetch,
      nowMs: 1_700_000_120_000,
    })
    assert.equal(jfk.atis?.source, 'faa-datis')
    assert.equal(jfk.atis?.label, 'LIVE FAA D-ATIS')
    assert.equal(jfk.atis?.infoCode, 'K')
    assert.ok(jfk.atis?.arr?.includes('RWY 22L'))
    assert.ok(jfk.atis?.dep?.includes('RWY 22R'))

    const invalid = await fetchAviationWeather({ station: 'BAD!', fetchImpl: mockFetch })
    assert.equal(invalid.source, 'unavailable')
    assert.ok(invalid.error?.includes('Invalid ICAO'))

    process.env.PIT_LANE_METAR = '0'
    const offline = await fetchAviationWeather({ fetchImpl: mockFetch })
    assert.equal(offline.offline, true)
    assert.equal(offline.source, 'offline')
  } finally {
    clearAviationWeatherCache()
    if (prevEnv === undefined) delete process.env.PIT_LANE_METAR
    else process.env.PIT_LANE_METAR = prevEnv
  }
})

test('/api/metar enforces refresh rate limit and per-station refresh cooldown', async () => {
  clearAviationWeatherCache()
  const { GET: getMetar } = await import('../src/app/(frontend)/api/metar/route')
  const prevEnv = process.env.PIT_LANE_METAR
  const prevFetch = globalThis.fetch
  delete process.env.PIT_LANE_METAR

  let upstreamCalls = 0
  globalThis.fetch = (async (url: string | URL | Request) => {
    upstreamCalls++
    const u = String(url)
    if (u.includes('ids=KJFK')) return new Response('KJFK 031251Z 21010KT 10SM FEW050 15/06 A3005', { status: 200 })
    return new Response('ZSHC 031300Z 08008KT CAVOK 20/12 Q1017 NOSIG', { status: 200 })
  }) as typeof fetch

  try {
    for (let i = 0; i < 4; i++) {
      const res = await getMetar(new Request('https://merakt.cn/api/metar?station=ZSHC&refresh=1', {
        headers: { 'x-real-ip': '198.51.100.77' },
      }))
      assert.equal(res.status, 200)
    }
    const blocked = await getMetar(new Request('https://merakt.cn/api/metar?station=ZSHC&refresh=1', {
      headers: { 'x-real-ip': '198.51.100.77' },
    }))
    assert.equal(blocked.status, 429)
    assert.equal(blocked.headers.get('Retry-After'), '60')

    const beforeJfk = upstreamCalls
    const firstJfk = await getMetar(new Request('https://merakt.cn/api/metar?station=KJFK&refresh=1', {
      headers: { 'x-real-ip': '198.51.100.78' },
    }))
    assert.equal(firstJfk.status, 200)
    assert.equal(upstreamCalls, beforeJfk + 1)

    const secondJfk = await getMetar(new Request('https://merakt.cn/api/metar?station=KJFK&refresh=1', {
      headers: { 'x-real-ip': '198.51.100.79' },
    }))
    assert.equal(secondJfk.status, 200)
    assert.equal(upstreamCalls, beforeJfk + 1)
    assert.equal(secondJfk.headers.get('Cache-Control'), 'public, max-age=60, stale-while-revalidate=240')
  } finally {
    globalThis.fetch = prevFetch
    clearAviationWeatherCache()
    if (prevEnv === undefined) delete process.env.PIT_LANE_METAR
    else process.env.PIT_LANE_METAR = prevEnv
  }
})
