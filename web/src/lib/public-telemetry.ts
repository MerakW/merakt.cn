import { fetchAviationWeather, unavailableWeather } from './aviation-weather'
import { fetchBoincStats, unavailableBoincStats } from './boinc'
import { fetchGitHubProfile, unavailableGitHubProfile } from './github-profile'
import { fetchPaddockStatus, unavailablePaddockStatus } from './paddock-status'
import { telemetryIntervalMs } from './telemetry-intervals'

export function createFeed<T extends { fetchedAt: string; cached: boolean }>(
  interval: number,
  load: () => Promise<T>,
  available: (value: T) => boolean,
  empty: () => T,
) {
  let snapshot: T | undefined
  let pending: Promise<T> | undefined
  let timer: NodeJS.Timeout | undefined

  function read(): T {
    // A failed refresh must never renew the age of a previously successful report.
    if (!snapshot || Date.now() - Date.parse(snapshot.fetchedAt) >= interval * 3) return empty()
    return { ...snapshot, cached: true }
  }

  function refresh(): Promise<T> {
    if (pending) return pending
    pending = load().then(value => {
      if (value.cached || !available(value)) return read()
      snapshot = value
      return value
    }).catch(error => {
      console.error('公共数据刷新失败', error)
      return read()
    }).finally(() => { pending = undefined })
    return pending
  }

  function start() {
    if (timer) return
    timer = setInterval(refresh, interval)
    timer.unref()
    void refresh()
  }

  return { read, refresh, start }
}

function createTelemetry() {
  return {
    boinc: createFeed(telemetryIntervalMs.boinc, () => fetchBoincStats({ refresh: true }), v => v.status !== 'unavailable', unavailableBoincStats),
    weather: createFeed(telemetryIntervalMs.weather, () => fetchAviationWeather({ refresh: true }), v => Boolean(v.metarRaw), unavailableWeather),
    status: createFeed(telemetryIntervalMs.status, () => fetchPaddockStatus({ refresh: true }), v => v.overall !== 'unavailable', unavailablePaddockStatus),
    github: createFeed(telemetryIntervalMs.github, () => fetchGitHubProfile({ refresh: true }), v => v.status === 'ok', unavailableGitHubProfile),
  }
}

// Next bundles instrumentation, server components and API handlers separately.
const host = globalThis as typeof globalThis & { merakTelemetry?: ReturnType<typeof createTelemetry> }
export const publicTelemetry = host.merakTelemetry ??= createTelemetry()

export function startPublicTelemetry() {
  for (const feed of Object.values(publicTelemetry)) feed.start()
  return publicTelemetry
}
