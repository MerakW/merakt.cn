import test from 'node:test'
import assert from 'node:assert/strict'
import { publicFlight } from '../src/lib/flights/public'
import {
  airborneProgress,
  filterFlights,
  flightURL,
  indexFlights,
  parseFlightLocation,
} from '../src/lib/flights/explorer'
import { flightCollection } from '../src/lib/flights/collection'
import type { FlightRecord } from '../src/lib/flights/types'

function make(overrides: Partial<FlightRecord> = {}) {
  return publicFlight({
    id: 1,
    importKey: 'private',
    date: '2026-07-02',
    from: 'HGH',
    to: 'NRT',
    airline: 'ANA',
    flightNumber: 'NH930',
    aircraft: 'Boeing 787-9',
    registration: 'JA873A',
    visibility: 'public',
    state: 'completed',
    ...overrides,
  })
}
function parse(href: string) {
  const url = new URL(href, 'http://localhost')
  return parseFlightLocation(url.pathname, url.searchParams)
}
test('flight links preserve IDs, filters, collection variants and local preview isolation', () => {
  assert.equal(parse('/flights?flight=0').data.flight, '0')
  assert.equal(parse('/flights/flight/2').data.flight, '2')
  assert.equal(parse('/flights/aircraft/JA873A').data.registration, 'JA873A')
  assert.equal(parse('/flights/airport/HGH').data.tab, 'airports')
  const data = { year: '2026', route: 'HGH–NRT', q: '东京', flight: '13' }
  assert.deepEqual(parse(flightURL('logbook', data)), { page: 'logbook', data, design: false })
  assert.deepEqual(parse(flightURL('atlas', data, true)), { page: 'atlas', data, design: true })
  const selection = { tab: 'aircraft' as const, carrier: 'AIR FRANCE', model: 'Boeing 777-300ER' }
  assert.deepEqual(parse(flightURL('collection', selection)).data, selection)
})
test('combined filters, diversions, both directions and normalized searches agree', () => {
  const index = indexFlights(
    [
      make(),
      make({ id: 2, from: 'NRT', to: 'PEK', divertedTo: 'HGH', flightNumber: 'NH929', date: '2026-07-10' }),
      make({ id: 3, state: 'cancelled' }),
    ],
    [],
    (code) => (code === 'NRT' ? '东京成田' : '杭州'),
    (v) => v,
  )
  const both = filterFlights(index, {
    year: '2026',
    family: '787',
    state: 'completed',
    carrier: 'ANA',
    airport: 'HGH',
    route: 'HGH–NRT',
    registration: 'JA873A',
    q: '东京 7879 ja-873a',
  })
  assert.deepEqual(
    both.map((f) => f.id),
    [2, 1],
  )
  assert.deepEqual(
    filterFlights(index, { from: 'NRT', to: 'HGH', q: 'ANA929' }).map((f) => f.id),
    [2],
  )
  assert.equal(filterFlights(index, { airport: 'PEK' }).length, 0)
  assert.equal(filterFlights(index, { state: 'cancelled', model: 'Boeing 787-9' }).length, 1)
})
test('non-logo airlines remain accessible from collection and logbook', () => {
  const f = make({ airline: 'Air France', flightNumber: 'AF111' })
  const [carrier] = flightCollection([f]).carriers
  assert.equal(carrier.name, 'Air France')
  assert.equal(
    filterFlights(
      indexFlights(
        [f],
        [],
        (v) => v,
        (v) => v,
      ),
      { carrier: carrier.key },
    ).length,
    1,
  )
})
test('only actual takeoff inside the public time window can show estimated progress', () => {
  const window = {
    state: 'unconfirmed' as const,
    takeoffUTC: '2026-07-02T00:00:00Z',
    arrivalUTC: '2026-07-02T02:00:00Z',
  }
  const now = Date.parse('2026-07-02T01:00:00Z')
  assert.equal(airborneProgress(make(window), now), 0.5)
  assert.equal(airborneProgress(make({ ...window, takeoffUTC: undefined }), now), null)
  assert.equal(airborneProgress(make({ ...window, touchdownUTC: '2026-07-02T00:55:00Z' }), now), null)
  assert.equal(airborneProgress(make(window), Date.parse(window.arrivalUTC)), null)
  const hidden = make({
    ...window,
    state: 'planned',
    hideSchedule: true,
    note: 'private',
    privateDetails: { pnr: 'private' },
  })
  assert.equal(airborneProgress(hidden, now), null)
  assert.equal(hidden.date, '2026-**-**')
  assert.doesNotMatch(JSON.stringify(hidden), /private|2026-07-02/)
})
