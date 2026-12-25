import { flightIdentity } from './airlines'
import { flightAlliance } from './alliances'
import { aircraftFamily, carrierCode } from './collection'
import type { publicFlight } from './public'
import { landingAirport, routeKey } from './souvenirs'
import type { Airport, FlightState } from './types'

type Flight = ReturnType<typeof publicFlight>
export type FlightView = 'overview' | 'atlas' | 'logbook' | 'collection'
export type FlightFilters = {
  year?: string
  airport?: string
  route?: string
  from?: string
  to?: string
  carrier?: string
  family?: string
  model?: string
  registration?: string
  alliance?: string
  state?: FlightState | 'history'
  q?: string
  view?: 'tags'
}
export type FlightLocation = FlightFilters & {
  tab?: 'aircraft' | 'airports' | 'airlines' | 'airframes'
  maker?: string
  flight?: string
}
const fields = [
  'year',
  'airport',
  'route',
  'from',
  'to',
  'carrier',
  'family',
  'model',
  'registration',
  'alliance',
  'state',
  'q',
  'view',
  'tab',
  'maker',
  'flight',
] as const
const objects = {
  airport: ['airport', 'airports'],
  aircraft: ['registration', 'airframes'],
  family: ['family', 'aircraft'],
  airline: ['carrier', 'airlines'],
} as const

export function parseFlightLocation(path: string, query: URLSearchParams) {
  const parts = path.split('/').filter(Boolean)
  const design = parts[0] === 'design'
  const [section, id] = parts.slice(design ? 2 : 1)
  const data: FlightLocation = Object.fromEntries(
    fields.flatMap((key) => (query.get(key) ? [[key, query.get(key)]] : [])),
  )
  let page: FlightView = 'overview'
  if (section === 'atlas' || section === 'logbook' || section === 'collection') page = section
  if (design) {
    const mode = query.get('page')
    if (mode === 'atlas' || mode === 'logbook' || mode === 'collection') page = mode
  }
  if (id && section === 'flight') data.flight = decodeURIComponent(id)
  if (id && Object.hasOwn(objects, section)) {
    const [key, tab] = objects[section as keyof typeof objects]
    page = 'collection'
    data.tab ||= tab
    data[key] = decodeURIComponent(id)
  }
  return { page, data, design }
}

export function flightURL(page: FlightView, data: FlightLocation = {}, design = false) {
  const params = new URLSearchParams()
  for (const key of fields) if (data[key]) params.set(key, data[key])
  let path = '/flights'
  if (design) {
    path = '/design/flights'
    if (page !== 'overview') params.set('page', page)
  } else if (page === 'overview' && data.flight) {
    path += '/flight/' + encodeURIComponent(data.flight)
    params.delete('flight')
  } else if (page !== 'overview') {
    path += '/' + page
    if (page === 'collection') {
      for (const [name, [field, tab]] of Object.entries(objects)) {
        if (!data[field]) continue
        path = '/flights/' + name + '/' + encodeURIComponent(data[field])
        params.delete(field)
        if (data.tab === tab) params.delete('tab')
        break
      }
    }
  }
  return path + (params.size ? '?' + params.toString() : '')
}

export const newestFirst = (a: Flight, b: Flight) =>
  Number(b.dateHidden) - Number(a.dateHidden) || (b.departureUTC || b.date).localeCompare(a.departureUTC || a.date)
const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s-]+/g, '')

export function indexFlights(
  flights: Flight[],
  airports: Airport[],
  names: (code: string) => string,
  translate: (label: string) => string,
) {
  const places = new Map(airports.map((a) => [a.iata, [a.iata, a.city, a.name, names(a.iata)]]))
  return [...flights].sort(newestFirst).map((f) => {
    const { label, icao, airline } = flightIdentity(f)
    const family = aircraftFamily(f.aircraft)?.key
    const terms = [
      label,
      icao,
      airline?.name,
      f.airline,
      f.flightNumber,
      f.registration,
      family,
      f.aircraft,
      f.aircraftCode,
      ...[f.from, f.to, f.divertedTo].flatMap((code) => code && (places.get(code) || [code, names(code)])),
    ]
    const text = terms
      .flatMap((term) => (term ? [term, translate(term)] : []))
      .map(normalize)
      .join(' ')
    return { f, text, family, carrier: carrierCode(f) }
  })
}

export function filterFlights(index: ReturnType<typeof indexFlights>, filters: FlightFilters) {
  const { year, airport, from, to, route, carrier, alliance, family, model, registration, state, q } = filters
  const words = q?.trim().split(/\s+/).map(normalize)
  return index
    .filter(
      ({ f, text, family: group, carrier: code }) =>
        (!year || f.date.startsWith(year)) &&
        (!state || (state === 'history' ? f.state !== 'planned' : f.state === state)) &&
        (!airport || airport === f.from || airport === landingAirport(f)) &&
        (!from || from === f.from) &&
        (!to || to === landingAirport(f)) &&
        (!route || routeKey(f) === route) &&
        (!carrier || code === carrier) &&
        (!alliance || (flightAlliance(f)?.key || 'others') === alliance) &&
        (!family || family === group) &&
        (!model || model === f.aircraft) &&
        (!registration || registration === f.registration) &&
        (!words || words.every((word) => text.includes(word))),
    )
    .map(({ f }) => f)
}

// An actual takeoff is required. The schedule only bounds the estimated progress.
export function airborneProgress(f: Flight, now: number) {
  if (
    f.dateHidden ||
    f.state === 'cancelled' ||
    f.state === 'completed' ||
    f.touchdownUTC ||
    f.actualArrivalUTC ||
    !f.takeoffUTC ||
    !f.arrivalUTC
  )
    return null
  const start = Date.parse(f.takeoffUTC),
    end = Date.parse(f.arrivalUTC)
  return start <= now && now < end ? (now - start) / (end - start) : null
}
