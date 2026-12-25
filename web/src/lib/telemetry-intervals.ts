const minute = 60_000
const hour = 60 * minute

export const telemetryIntervalMs = {
  status: 5 * minute,
  weather: hour,
  boinc: 12 * hour,
  github: 12 * hour,
} as const
