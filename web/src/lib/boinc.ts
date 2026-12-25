import { telemetryIntervalMs } from './telemetry-intervals'

export const DEFAULT_BOINC_NODE = {
  username: 'merak',
  cpid: '4e3b86754d3a32ce386a6069114201c7',
  project: 'Asteroids@home',
  userId: '1468524',
  projectUrl: 'https://asteroidsathome.net/boinc/',
  profileUrl: 'https://asteroidsathome.net/boinc/show_user.php?userid=1468524',
  statsUrl: 'https://stats.free-dc.org/userbycpid/4e3b86754d3a32ce386a6069114201c7',
} as const

const DEFAULT_TIMEOUT_MS = 5000

export interface BoincXmlStats {
  userId?: string
  cpid?: string
  username?: string
  totalCredit: number | null
  rac: number | null
  lastCreditAt: string | null
  joinedAt: string | null
}

export interface BoincFreeDcStats {
  totalCredit: number | null
  rac: number | null
  todayCredit: number | null
  yesterdayCredit: number | null
  last7Credit: number | null
  last28Credit: number | null
  projectRank: number | null
  globalRank: number | null
  userId?: string
}

export interface BoincStatsPayload {
  username: string
  cpid: string
  project: string
  userId: string
  profileUrl: string
  statsUrl: string
  status: 'active' | 'idle' | 'unavailable'
  totalCredit: number | null
  rac: number | null
  todayCredit: number | null
  yesterdayCredit: number | null
  last7Credit: number | null
  last28Credit: number | null
  projectRank: number | null
  globalRank: number | null
  lastCreditAt: string | null
  joinedAt: string | null
  fetchedAt: string
  cached: boolean
  sources: Array<'asteroids@home' | 'free-dc'>
  error?: string
}

interface CacheEntry {
  fetchedAtMs: number
  payload: BoincStatsPayload
}

let cachedEntry: CacheEntry | null = null

export function clearBoincStatsCache(): void {
  cachedEntry = null
}

function parseFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw !== 'string') return null
  const cleaned = raw.replaceAll(',', '').trim()
  if (!cleaned) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

function parsePositiveInt(raw: unknown): number | null {
  const n = parseFiniteNumber(raw)
  if (n === null || n <= 0) return null
  return Math.round(n)
}

function parseUnixSeconds(raw: string | undefined): string | null {
  const n = parseFiniteNumber(raw)
  if (n === null || n <= 0) return null
  const ms = n * 1000
  const date = new Date(ms)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

function extractXmlTag(xml: string, tag: string): string | undefined {
  const match = xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i'))
  return match?.[1]?.trim()
}

export function parseAsteroidsUserXml(xml: string): BoincXmlStats | null {
  if (!xml || !/<user[\s>]/i.test(xml)) return null
  const totalCredit = parseFiniteNumber(extractXmlTag(xml, 'total_credit'))
  const rac = parseFiniteNumber(extractXmlTag(xml, 'expavg_credit'))
  if (totalCredit === null && rac === null) return null
  return {
    userId: extractXmlTag(xml, 'id') || undefined,
    cpid: extractXmlTag(xml, 'cpid') || undefined,
    username: extractXmlTag(xml, 'name') || undefined,
    totalCredit,
    rac,
    lastCreditAt: parseUnixSeconds(extractXmlTag(xml, 'expavg_time')),
    joinedAt: parseUnixSeconds(extractXmlTag(xml, 'create_time')),
  }
}

export function parseFreeDcRows(data: unknown): BoincFreeDcStats | null {
  if (!data || typeof data !== 'object') return null
  const rows = (data as { aaData?: unknown }).aaData
  if (!Array.isArray(rows) || rows.length === 0) return null

  const normalizedRows = rows.filter((row): row is unknown[] => Array.isArray(row))
  const combinedRow = normalizedRows.find(
    row => String(row[1] ?? '').trim() === '' || String(row[23] ?? '').toLowerCase() === 'combined',
  )
  const projectRow =
    normalizedRows.find(
      row =>
        String(row[1] ?? '').toLowerCase() === 'ast' ||
        String(row[23] ?? '').toLowerCase().includes('asteroids'),
    ) ?? combinedRow

  if (!projectRow) return null

  return {
    totalCredit: parseFiniteNumber(projectRow[2]),
    todayCredit: parseFiniteNumber(projectRow[3]),
    yesterdayCredit: parseFiniteNumber(projectRow[5]),
    rac: parseFiniteNumber(projectRow[6]),
    projectRank: parsePositiveInt(projectRow[12]),
    globalRank: parsePositiveInt(combinedRow?.[12]),
    last7Credit: parseFiniteNumber(projectRow[19]),
    last28Credit: parseFiniteNumber(projectRow[20]),
    userId: typeof projectRow[24] === 'string' && projectRow[24].trim() ? projectRow[24].trim() : undefined,
  }
}

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/xml, application/json, text/plain;q=0.9, */*;q=0.8',
      'User-Agent': 'Merakt.cn-Paddock/1.0 (+https://merakt.cn/merak)',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.text()
}

export interface FetchBoincOptions {
  refresh?: boolean
  timeoutMs?: number
  fetcher?: (url: string, timeoutMs: number) => Promise<string>
}

export async function fetchBoincStats(options: FetchBoincOptions = {}): Promise<BoincStatsPayload> {
  const now = Date.now()
  if (!options.refresh && cachedEntry && now - cachedEntry.fetchedAtMs < telemetryIntervalMs.boinc) {
    return { ...cachedEntry.payload, cached: true }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const freeDcTimeoutMs = options.timeoutMs ?? Math.max(timeoutMs, 9500)
  const loader = options.fetcher ?? fetchText
  const xmlUrl = `https://asteroidsathome.net/boinc/show_user.php?userid=${encodeURIComponent(DEFAULT_BOINC_NODE.userId)}&format=xml`
  const freeDcUrl = `https://stats.free-dc.org/php/datatables/sql/userbycpid_dt_sql.php?cpid=${encodeURIComponent(DEFAULT_BOINC_NODE.cpid)}`

  const [xmlResult, freeDcResult] = await Promise.allSettled([
    loader(xmlUrl, timeoutMs).then(parseAsteroidsUserXml),
    loader(freeDcUrl, freeDcTimeoutMs).then(text => parseFreeDcRows(JSON.parse(text))),
  ])

  const xmlStats = xmlResult.status === 'fulfilled' ? xmlResult.value : null
  const freeDcStats = freeDcResult.status === 'fulfilled' ? freeDcResult.value : null

  const sources: Array<'asteroids@home' | 'free-dc'> = []
  if (xmlStats) sources.push('asteroids@home')
  if (freeDcStats) sources.push('free-dc')

  if (sources.length === 0) {
    if (cachedEntry) {
      return { ...cachedEntry.payload, cached: true }
    }
    return unavailableBoincStats(now)
  }

  const totalCredit = xmlStats?.totalCredit ?? freeDcStats?.totalCredit ?? null
  const rac = xmlStats?.rac ?? freeDcStats?.rac ?? null

  const payload: BoincStatsPayload = {
    username: xmlStats?.username || DEFAULT_BOINC_NODE.username,
    cpid: xmlStats?.cpid || DEFAULT_BOINC_NODE.cpid,
    project: DEFAULT_BOINC_NODE.project,
    userId: xmlStats?.userId || freeDcStats?.userId || DEFAULT_BOINC_NODE.userId,
    profileUrl: DEFAULT_BOINC_NODE.profileUrl,
    statsUrl: DEFAULT_BOINC_NODE.statsUrl,
    status: rac !== null && rac >= 1 ? 'active' : totalCredit !== null ? 'idle' : 'unavailable',
    totalCredit,
    rac,
    todayCredit: freeDcStats?.todayCredit ?? null,
    yesterdayCredit: freeDcStats?.yesterdayCredit ?? null,
    last7Credit: freeDcStats?.last7Credit ?? null,
    last28Credit: freeDcStats?.last28Credit ?? null,
    projectRank: freeDcStats?.projectRank ?? null,
    globalRank: freeDcStats?.globalRank ?? null,
    lastCreditAt: xmlStats?.lastCreditAt ?? null,
    joinedAt: xmlStats?.joinedAt ?? null,
    fetchedAt: new Date(now).toISOString(),
    cached: false,
    sources,
  }

  cachedEntry = { fetchedAtMs: now, payload }
  return payload
}

export function unavailableBoincStats(now = Date.now()): BoincStatsPayload {
  return {
    username: DEFAULT_BOINC_NODE.username,
    cpid: DEFAULT_BOINC_NODE.cpid,
    project: DEFAULT_BOINC_NODE.project,
    userId: DEFAULT_BOINC_NODE.userId,
    profileUrl: DEFAULT_BOINC_NODE.profileUrl,
    statsUrl: DEFAULT_BOINC_NODE.statsUrl,
    status: 'unavailable',
    totalCredit: null,
    rac: null,
    todayCredit: null,
    yesterdayCredit: null,
    last7Credit: null,
    last28Credit: null,
    projectRank: null,
    globalRank: null,
    lastCreditAt: null,
    joinedAt: null,
    fetchedAt: new Date(now).toISOString(),
    cached: false,
    sources: [],
    error: 'BOINC upstream temporarily unavailable',
  }
}
