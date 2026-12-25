import { telemetryIntervalMs } from './telemetry-intervals'

export const STATUS_PAGE_SLUG = 'main'
export const STATUS_PAGE_URL = 'https://status.merakt.cn/status/main'

const DEFAULT_TIMEOUT_MS = 5000

export interface ServiceMonitorStatus {
  id: number
  name: string
  status: 'up' | 'down' | 'pending' | 'unknown'
  pingMs: number | null
  uptime24h: number | null
  recentBeats: Array<'up' | 'down' | 'pending'>
}

export interface PaddockStatusPayload {
  statusUrl: string
  overall: 'operational' | 'degraded' | 'unavailable'
  onlineCount: number
  totalCount: number
  avgPingMs: number | null
  monitors: ServiceMonitorStatus[]
  fetchedAt: string
  cached: boolean
  error?: string
}

interface CacheEntry {
  fetchedAtMs: number
  payload: PaddockStatusPayload
}

let cachedStatus: CacheEntry | null = null

export function clearPaddockStatusCache(): void {
  cachedStatus = null
}

function mapBeatStatus(code: unknown): 'up' | 'down' | 'pending' {
  if (code === 1) return 'up'
  if (code === 0) return 'down'
  return 'pending'
}

export function parseUptimeKumaPayloads(
  pageJson: unknown,
  heartbeatJson: unknown,
): ServiceMonitorStatus[] {
  if (!pageJson || typeof pageJson !== 'object') return []
  const groups = (pageJson as { publicGroupList?: unknown }).publicGroupList
  if (!Array.isArray(groups)) return []

  const hbList =
    heartbeatJson && typeof heartbeatJson === 'object'
      ? ((heartbeatJson as { heartbeatList?: Record<string, unknown[]> }).heartbeatList ?? {})
      : {}
  const uptimeList =
    heartbeatJson && typeof heartbeatJson === 'object'
      ? ((heartbeatJson as { uptimeList?: Record<string, unknown> }).uptimeList ?? {})
      : {}

  const monitors: ServiceMonitorStatus[] = []
  for (const group of groups) {
    if (!group || typeof group !== 'object') continue
    const list = (group as { monitorList?: unknown }).monitorList
    if (!Array.isArray(list)) continue
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue
      const id = Number((raw as { id?: unknown }).id)
      const name = String((raw as { name?: unknown }).name ?? '').trim()
      if (!Number.isFinite(id) || !name) continue

      const beatsRaw = Array.isArray(hbList[String(id)]) ? hbList[String(id)] : []
      const recentBeats = beatsRaw.slice(-14).map(item =>
        mapBeatStatus(item && typeof item === 'object' ? (item as { status?: unknown }).status : undefined),
      )
      const last = beatsRaw.at(-1) as { status?: unknown; ping?: unknown } | undefined
      const status = last ? mapBeatStatus(last.status) : 'unknown'
      const pingNum = typeof last?.ping === 'number' && Number.isFinite(last.ping) ? Math.round(last.ping) : null
      const upRaw = uptimeList[`${id}_24`]
      const uptime24h = typeof upRaw === 'number' && Number.isFinite(upRaw) ? Math.round(upRaw * 1000) / 10 : null

      monitors.push({
        id,
        name,
        status,
        pingMs: pingNum,
        uptime24h,
        recentBeats,
      })
    }
  }
  return monitors
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Merakt.cn-Paddock/1.0 (+https://merakt.cn/merak)',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

export async function fetchPaddockStatus(options: {
  refresh?: boolean
  timeoutMs?: number
  fetcher?: (url: string, timeoutMs: number) => Promise<unknown>
} = {}): Promise<PaddockStatusPayload> {
  const now = Date.now()
  if (!options.refresh && cachedStatus && now - cachedStatus.fetchedAtMs < telemetryIntervalMs.status) {
    return { ...cachedStatus.payload, cached: true }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const loader = options.fetcher ?? fetchJson

  try {
    const [pageJson, heartbeatJson] = await Promise.all([
      loader(`https://status.merakt.cn/api/status-page/${STATUS_PAGE_SLUG}`, timeoutMs),
      loader(`https://status.merakt.cn/api/status-page/heartbeat/${STATUS_PAGE_SLUG}`, timeoutMs),
    ])

    const monitors = parseUptimeKumaPayloads(pageJson, heartbeatJson)
    if (monitors.length === 0) {
      throw new Error('No monitors parsed')
    }

    const onlineCount = monitors.filter(m => m.status === 'up').length
    const pings = monitors.map(m => m.pingMs).filter((p): p is number => p !== null && p >= 0)
    const avgPingMs = pings.length > 0 ? Math.round(pings.reduce((a, b) => a + b, 0) / pings.length) : null

    const payload: PaddockStatusPayload = {
      statusUrl: STATUS_PAGE_URL,
      overall: onlineCount === monitors.length ? 'operational' : 'degraded',
      onlineCount,
      totalCount: monitors.length,
      avgPingMs,
      monitors,
      fetchedAt: new Date(now).toISOString(),
      cached: false,
    }
    cachedStatus = { fetchedAtMs: now, payload }
    return payload
  } catch {
    if (cachedStatus) {
      return { ...cachedStatus.payload, cached: true }
    }
    return unavailablePaddockStatus(now)
  }
}

export function unavailablePaddockStatus(now = Date.now()): PaddockStatusPayload {
  return {
    statusUrl: STATUS_PAGE_URL,
    overall: 'unavailable',
    onlineCount: 0,
    totalCount: 0,
    avgPingMs: null,
    monitors: [],
    fetchedAt: new Date(now).toISOString(),
    cached: false,
    error: 'Status telemetry temporarily unavailable',
  }
}
