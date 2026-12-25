import { Temporal } from '@js-temporal/polyfill'
import type { publicFlight } from './public'

type Flight = ReturnType<typeof publicFlight>
export function instantMilliseconds(value?: string): number | null {
  if (!value) return null
  try {
    return Temporal.Instant.from(value).epochMilliseconds
  } catch {
    return null
  }
}
export function operationTimeline(f: Flight) {
  const allowed = !f.dateHidden && f.state !== 'planned' && f.state !== 'cancelled'
  const events = [f.actualDepartureUTC, f.takeoffUTC, f.touchdownUTC, f.actualArrivalUTC].map((value) =>
    allowed ? instantMilliseconds(value) : null,
  )
  const duration = (a: number | null, b: number | null) => (a !== null && b !== null && b >= a ? (b - a) / 60000 : null)
  const [out, off, on, gate] = events
  const segments = [duration(out, off), duration(off, on), duration(on, gate)]
  const total = duration(out, gate)
  const coherent = total !== null && segments.every((value) => value !== null)
  const scheduledArrival = instantMilliseconds(f.arrivalUTC)
  return {
    events,
    segments,
    total,
    airborne: segments[1],
    coherent,
    scheduled: f.dateHidden ? null : duration(instantMilliseconds(f.departureUTC), scheduledArrival),
    arrivalDeviation:
      allowed && !f.divertedTo && gate !== null && scheduledArrival !== null ? (gate - scheduledArrival) / 60000 : null,
  }
}
export function localOperationTime(value: number | null, zone?: string): string | null {
  if (value === null) return null
  if (!zone) return new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  try {
    return Temporal.Instant.fromEpochMilliseconds(value)
      .toZonedDateTimeISO(zone)
      .toPlainDateTime()
      .toString({ smallestUnit: 'minute' })
      .replace('T', ' ')
  } catch {
    return new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  }
}
