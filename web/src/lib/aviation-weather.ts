export const DEFAULT_WEATHER_STATION = 'ZSHC'

const WEATHER_TTL_MS = 10 * 60 * 1000
const MAX_CACHE_ENTRIES = 64
const DEFAULT_TIMEOUT_MS = 4500

export type FlightCategory = 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | 'UNKNOWN'

export interface ParsedMetarSummary {
  station: string
  observedAt?: string
  wind?: string
  windDirDeg?: number | null
  windSpeedKt?: number | null
  visibility?: string
  clouds?: string
  weather?: string
  tempC?: number | null
  dewpointC?: number | null
  qnh?: string
  qnhHpa?: number | null
  flightCategory: FlightCategory
}

export interface AtisReport {
  station: string
  source: 'faa-datis' | 'derived-metar'
  label: string
  infoCode?: string
  runways?: string
  frequency?: string
  text: string
  arr?: string
  dep?: string
}

export interface AviationWeatherPayload {
  station: string
  fetchedAt: string
  cached: boolean
  offline: boolean
  metarRaw: string | null
  metarSummary: ParsedMetarSummary | null
  tafRaw?: string | null
  atis?: AtisReport | null
  source: 'aviationweather.gov' | 'offline' | 'unavailable'
  error?: string
}

interface CacheEntry {
  fetchedAtMs: number
  metarRaw: string | null
  tafRaw?: string | null
  faaAtis?: AtisReport | null
}

const weatherCache = new Map<string, CacheEntry>()

interface AirportAtisMeta {
  name: string
  freq: string
  lowWindRwys: string
  highWindRwys: string
}

const AIRPORT_ATIS_META: Record<string, AirportAtisMeta> = {
  ZSHC: { name: 'HANGZHOU XIAOSHAN', freq: '127.250 MHz', lowWindRwys: '06 / 07', highWindRwys: '24 / 25' },
  ZSSS: { name: 'SHANGHAI HONGQIAO', freq: '126.250 MHz', lowWindRwys: '18L / 18R', highWindRwys: '36L / 36R' },
  ZSPD: { name: 'SHANGHAI PUDONG', freq: '127.850 MHz', lowWindRwys: '16L / 17R', highWindRwys: '34R / 35L' },
  ZBAA: { name: 'BEIJING CAPITAL', freq: '127.600 MHz', lowWindRwys: '01 / 36R', highWindRwys: '18L / 19' },
  ZGGG: { name: 'GUANGZHOU BAIYUN', freq: '128.600 MHz', lowWindRwys: '01 / 02R', highWindRwys: '19 / 20L' },
  VHHH: { name: 'HONG KONG INTL', freq: '128.200 MHz', lowWindRwys: '07L / 07R', highWindRwys: '25L / 25R' },
  RJTT: { name: 'TOKYO HANEDA', freq: '128.800 MHz', lowWindRwys: '34L / 34R', highWindRwys: '16L / 16R' },
  WSSS: { name: 'SINGAPORE CHANGI', freq: '128.600 MHz', lowWindRwys: '02L / 02C', highWindRwys: '20R / 20C' },
  EGLL: { name: 'LONDON HEATHROW', freq: '128.075 MHz', lowWindRwys: '09L / 09R', highWindRwys: '27L / 27R' },
}

export function clearAviationWeatherCache(): void {
  weatherCache.clear()
}

export function normalizeIcao(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim().toUpperCase()
  return /^[A-Z][A-Z0-9]{3}$/.test(trimmed) ? trimmed : null
}

export function isFaaDatisStation(station: string): boolean {
  return /^(K[A-Z0-9]{3}|PA[A-Z0-9]{2}|PH[A-Z0-9]{2}|TJ[A-Z0-9]{2})$/.test(station)
}

function parseSignedTemp(token: string): number {
  if (token.startsWith('M')) {
    return -Number.parseInt(token.slice(1), 10)
  }
  return Number.parseInt(token, 10)
}

export function parseMetarSummary(raw: string, fallbackStation = DEFAULT_WEATHER_STATION): ParsedMetarSummary {
  const clean = raw.replace(/\s+/g, ' ').trim()
  const tokens = clean.split(' ').filter(Boolean)
  const stationToken = tokens.find(t => /^[A-Z][A-Z0-9]{3}$/.test(t) && t !== 'AUTO' && t !== 'COR')
  const station = stationToken ?? fallbackStation

  const timeMatch = clean.match(/\b(\d{6}Z)\b/)
  const observedAt = timeMatch?.[1]

  let wind: string | undefined
  let windDirDeg: number | null = null
  let windSpeedKt: number | null = null
  const windMatch = clean.match(/\b(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)\b/)
  if (windMatch) {
    const [, dirRaw, spdRaw, gustRaw, unit] = windMatch
    const toKt = (v: number) => (unit === 'MPS' ? Math.round(v * 1.94384) : v)
    const spd = toKt(Number.parseInt(spdRaw, 10))
    const gust = gustRaw ? toKt(Number.parseInt(gustRaw, 10)) : null
    windSpeedKt = spd
    windDirDeg = dirRaw === 'VRB' ? null : Number.parseInt(dirRaw, 10)
    if (dirRaw === '000' && spd === 0) {
      wind = 'CALM'
    } else if (dirRaw === 'VRB') {
      wind = gust !== null ? `VRB ${spd}G${gust} kt` : `VRB ${spd} kt`
    } else {
      wind = gust !== null ? `${dirRaw}° ${spd}G${gust} kt` : `${dirRaw}° ${spd} kt`
    }
  }

  let visibility: string | undefined
  let visMiles: number | null = null
  if (/\bCAVOK\b/.test(clean)) {
    visibility = 'CAVOK (>=10 km)'
    visMiles = 10
  } else {
    const smMatch = clean.match(/\b(?:(\d+)\s+)?(\d+\/\d+|\d+)SM\b/)
    if (smMatch) {
      const whole = smMatch[1] ? Number.parseInt(smMatch[1], 10) : 0
      const frac = smMatch[2].includes('/')
        ? (() => {
            const [num, den] = smMatch[2].split('/').map(Number)
            return den ? num / den : 0
          })()
        : Number.parseInt(smMatch[2], 10)
      visMiles = whole + frac
      visibility = `${smMatch[0]}`
    } else {
      // Match 4-digit metric visibility token appearing after wind / before clouds
      const metVisToken = tokens.find((t, idx) => {
        if (!/^\d{4}$/.test(t)) return false
        const prev = tokens[idx - 1] ?? ''
        if (/^(Q|A)\d{4}$/.test(t)) return false
        if (/^\d{4}$/.test(prev) && t.includes('V')) return false
        // Exclude wind variable sector like 060V120 (doesn't match \d{4}) or RVR
        return idx >= 2
      })
      if (metVisToken) {
        const meters = Number.parseInt(metVisToken, 10)
        visibility = meters >= 9999 ? '>=10 km' : `${meters} m`
        visMiles = meters / 1609.34
      }
    }
  }

  const wxTokens = tokens.filter(t =>
    /^(?:\+|-|VC)?(?:MI|PR|BC|DR|BL|SH|TS|FZ)?(?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS)+$/.test(t) &&
    t !== 'NOSIG' &&
    t !== 'CAVOK',
  )
  const weather = wxTokens.length > 0 ? wxTokens.join(' ') : undefined

  const cloudTokens = tokens.filter(t => /^(FEW|SCT|BKN|OVC|VV)\d{3}(?:CB|TCU)?$/.test(t))
  let ceilingFt: number | null = null
  for (const ct of cloudTokens) {
    const m = ct.match(/^(BKN|OVC|VV)(\d{3})/)
    if (m) {
      const ft = Number.parseInt(m[2], 10) * 100
      if (ceilingFt === null || ft < ceilingFt) ceilingFt = ft
    }
  }
  const clearCloud = tokens.find(t => t === 'CAVOK' || t === 'NSC' || t === 'NCD' || t === 'CLR' || t === 'SKC')
  const clouds = cloudTokens.length > 0 ? cloudTokens.join(' ') : clearCloud

  let tempC: number | null = null
  let dewpointC: number | null = null
  const tdMatch = clean.match(/\b(M?\d{2})\/(M?\d{2})\b/)
  if (tdMatch) {
    tempC = parseSignedTemp(tdMatch[1])
    dewpointC = parseSignedTemp(tdMatch[2])
  }

  let qnh: string | undefined
  let qnhHpa: number | null = null
  const qMatch = clean.match(/\bQ(\d{4})\b/)
  const aMatch = clean.match(/\bA(\d{4})\b/)
  if (qMatch) {
    qnhHpa = Number.parseInt(qMatch[1], 10)
    const inHg = (qnhHpa * 0.02953).toFixed(2)
    qnh = `Q${qMatch[1]} (${inHg} inHg)`
  } else if (aMatch) {
    const inHgNum = Number.parseInt(aMatch[1], 10) / 100
    qnhHpa = Math.round(inHgNum / 0.02953)
    qnh = `Q${qnhHpa} (${inHgNum.toFixed(2)} inHg)`
  }

  let flightCategory: FlightCategory = 'UNKNOWN'
  if (visMiles !== null || ceilingFt !== null || /\bCAVOK\b/.test(clean)) {
    const c = ceilingFt ?? 99999
    const v = visMiles ?? 99
    if (c < 500 || v < 1) {
      flightCategory = 'LIFR'
    } else if (c < 1000 || v < 3) {
      flightCategory = 'IFR'
    } else if (c <= 3000 || v <= 5) {
      flightCategory = 'MVFR'
    } else {
      flightCategory = 'VFR'
    }
  }

  return {
    station,
    observedAt,
    wind,
    windDirDeg,
    windSpeedKt,
    visibility,
    clouds,
    weather,
    tempC,
    dewpointC,
    qnh,
    qnhHpa,
    flightCategory,
  }
}

export function deriveAtisFromMetar(
  station: string,
  metarRaw: string,
  summary = parseMetarSummary(metarRaw, station),
  nowMs = Date.now(),
): AtisReport {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const infoCode = letters[Math.floor(nowMs / (30 * 60 * 1000)) % letters.length]
  const meta = AIRPORT_ATIS_META[station]
  const dir = summary.windDirDeg ?? 0
  const runways = meta
    ? dir >= 150 && dir <= 330
      ? meta.highWindRwys
      : meta.lowWindRwys
    : undefined
  const labelName = meta ? `${station} (${meta.name})` : station
  const obs = summary.observedAt ?? 'LATEST'
  const windStr = summary.wind ?? 'CALM'
  const visStr = summary.visibility ?? '10KM+'
  const cloudStr = summary.clouds ?? 'NSC'
  const tempStr =
    summary.tempC !== null && summary.tempC !== undefined && summary.dewpointC !== null && summary.dewpointC !== undefined
      ? `TEMP ${summary.tempC} DEWPOINT ${summary.dewpointC}`
      : null
  const qnhStr = summary.qnhHpa ? `QNH ${summary.qnhHpa} HPA` : summary.qnh ?? null

  const parts = [
    `${labelName} ATIS INFO ${infoCode} ${obs}.`,
    runways ? `EXPECT ILS APCH RWY ${runways}.` : null,
    `WIND ${windStr}. VIS ${visStr}.${summary.weather ? ` WX ${summary.weather}.` : ''} CLD ${cloudStr}.`,
    [tempStr, qnhStr].filter(Boolean).join('. ') + (tempStr || qnhStr ? '.' : ''),
    `ADVISE ON INITIAL CONTACT YOU HAVE INFO ${infoCode}.`,
  ].filter(Boolean)

  return {
    station,
    source: 'derived-metar',
    label: 'DERIVED FROM LIVE METAR',
    infoCode,
    runways,
    frequency: meta?.freq,
    text: parts.join(' '),
  }
}

function setCacheEntry(station: string, entry: CacheEntry): void {
  if (weatherCache.has(station)) {
    weatherCache.delete(station)
  } else if (weatherCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = weatherCache.keys().next().value
    if (oldestKey !== undefined) weatherCache.delete(oldestKey)
  }
  weatherCache.set(station, entry)
}

async function fetchTextWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<string | null> {
  try {
    const res = await fetchImpl(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'text/plain, application/json' },
    })
    if (!res.ok) return null
    const text = (await res.text()).trim()
    return text || null
  } catch {
    return null
  }
}

interface FaaDatisItem {
  airport?: string
  type?: 'arr' | 'dep' | 'combined'
  code?: string
  datis?: string
}

async function fetchFaaDatis(
  station: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<AtisReport | null> {
  try {
    const res = await fetchImpl(`https://datis.clowd.io/api/${station}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    const data = (await res.json()) as unknown
    if (!Array.isArray(data) || data.length === 0) return null
    const items = data as FaaDatisItem[]
    const combined = items.find(i => i.type === 'combined' && i.datis)
    const arr = items.find(i => i.type === 'arr' && i.datis)
    const dep = items.find(i => i.type === 'dep' && i.datis)
    const primary = combined ?? arr ?? dep ?? items[0]
    if (!primary?.datis) return null

    const code = primary.code || arr?.code || dep?.code
    return {
      station,
      source: 'faa-datis',
      label: 'LIVE FAA D-ATIS',
      infoCode: code,
      text: primary.datis.trim(),
      arr: arr?.datis?.trim(),
      dep: dep?.datis?.trim(),
    }
  } catch {
    return null
  }
}

export async function fetchAviationWeather(options: {
  station?: string | null
  includeTaf?: boolean
  includeAtis?: boolean
  refresh?: boolean
  nowMs?: number
  fetchImpl?: typeof fetch
  timeoutMs?: number
} = {}): Promise<AviationWeatherPayload> {
  const nowMs = options.nowMs ?? Date.now()
  const rawInput = options.station?.trim()
  const station = rawInput ? normalizeIcao(rawInput) : DEFAULT_WEATHER_STATION

  if (!station) {
    return {
      station: (rawInput ?? '').toUpperCase() || DEFAULT_WEATHER_STATION,
      fetchedAt: new Date(nowMs).toISOString(),
      cached: false,
      offline: false,
      metarRaw: null,
      metarSummary: null,
      tafRaw: null,
      atis: null,
      source: 'unavailable',
      error: `Invalid ICAO station code: ${rawInput ?? ''}`,
    }
  }

  if (process.env.PIT_LANE_METAR === '0') {
    return unavailableWeather(station, nowMs)
  }

  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const existing = weatherCache.get(station)
  const cacheFresh = !options.refresh && existing && nowMs - existing.fetchedAtMs < WEATHER_TTL_MS

  let metarRaw = cacheFresh ? existing.metarRaw : null
  let tafRaw = cacheFresh ? existing.tafRaw : undefined
  let faaAtis = cacheFresh ? existing.faaAtis : undefined
  let fetchedAtMs = cacheFresh ? existing.fetchedAtMs : nowMs
  const usedCacheForMetar = Boolean(cacheFresh && existing.metarRaw)

  const tasks: Promise<void>[] = []

  if (!cacheFresh) {
    fetchedAtMs = nowMs
    tasks.push(
      fetchTextWithTimeout(
        `https://aviationweather.gov/api/data/metar?ids=${station}&format=raw`,
        fetchImpl,
        timeoutMs,
      ).then(res => {
        metarRaw = res ? res.split(/\r?\n/)[0]?.trim() ?? null : null
      }),
    )
  }

  if (options.includeTaf && (!cacheFresh || tafRaw === undefined)) {
    tasks.push(
      fetchTextWithTimeout(
        `https://aviationweather.gov/api/data/taf?ids=${station}&format=raw`,
        fetchImpl,
        timeoutMs,
      ).then(res => {
        tafRaw = res
      }),
    )
  }

  if (options.includeAtis && isFaaDatisStation(station) && (!cacheFresh || faaAtis === undefined)) {
    tasks.push(
      fetchFaaDatis(station, fetchImpl, timeoutMs).then(res => {
        faaAtis = res
      }),
    )
  }

  if (tasks.length > 0) {
    await Promise.all(tasks)
  }

  if (metarRaw || tafRaw || faaAtis) {
    setCacheEntry(station, {
      fetchedAtMs,
      metarRaw,
      tafRaw,
      faaAtis,
    })
  }

  const metarSummary = metarRaw ? parseMetarSummary(metarRaw, station) : null
  let atis: AtisReport | null = null
  if (options.includeAtis) {
    if (faaAtis) {
      atis = faaAtis
    } else if (metarRaw) {
      atis = deriveAtisFromMetar(station, metarRaw, metarSummary ?? undefined, nowMs)
    }
  }

  const hasLiveData = Boolean(metarRaw || tafRaw || atis)
  return {
    station,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
    cached: usedCacheForMetar && tasks.length === 0,
    offline: false,
    metarRaw,
    metarSummary,
    ...(options.includeTaf ? { tafRaw: tafRaw ?? null } : {}),
    ...(options.includeAtis ? { atis } : {}),
    source: hasLiveData ? 'aviationweather.gov' : 'unavailable',
    ...(hasLiveData ? {} : { error: `No live weather feed found for ${station}` }),
  }
}

export function unavailableWeather(station = DEFAULT_WEATHER_STATION, now = Date.now()): AviationWeatherPayload {
  const offline = process.env.PIT_LANE_METAR === '0'
  return {
    station,
    fetchedAt: new Date(now).toISOString(),
    cached: false,
    offline,
    metarRaw: null,
    metarSummary: null,
    tafRaw: null,
    atis: null,
    source: offline ? 'offline' : 'unavailable',
    error: offline ? 'Live aviation weather disabled (PIT_LANE_METAR=0)' : `No live weather feed found for ${station}`,
  }
}
