import { test } from 'node:test'
import assert from 'node:assert/strict'
import { operationTimeline, localOperationTime } from '../src/lib/flights/operation-timeline'
import { publicFlight } from '../src/lib/flights/public'
const f = publicFlight({
  importKey: '',
  visibility: 'public',
  state: 'completed',
  date: '2026-01-01',
  from: 'LAX',
  to: 'HND',
  actualDepartureUTC: '2026-01-01T23:50:00Z',
  takeoffUTC: '2026-01-02T00:10:00Z',
  touchdownUTC: '2026-01-02T10:10:00Z',
  actualArrivalUTC: '2026-01-02T10:20:00Z',
  arrivalUTC: '2026-01-02T10:00:00Z',
})
test('UTC durations cross midnight and form proportional complete segments', () => {
  const t = operationTimeline(f)
  assert.deepEqual(t.segments, [20, 600, 10])
  assert.equal(t.total, 630)
  assert.equal(t.arrivalDeviation, 20)
  assert.equal(t.coherent, true)
  assert.equal(localOperationTime(t.events[3], 'Asia/Tokyo'), '2026-01-02 19:20')
})
test('missing, invalid, reversed and diverted facts never become inferred segments', () => {
  assert.equal(operationTimeline({ ...f, takeoffUTC: undefined }).segments[0], null)
  assert.equal(operationTimeline({ ...f, actualArrivalUTC: 'invalid' }).total, null)
  assert.equal(operationTimeline({ ...f, touchdownUTC: f.actualDepartureUTC }).airborne, null)
  assert.equal(operationTimeline({ ...f, divertedTo: 'NRT' }).arrivalDeviation, null)
  assert.equal(operationTimeline({ ...f, takeoffUTC: f.actualArrivalUTC }).coherent, false)
})
test('masked and future records suppress all actual operations', () => {
  for (const change of [{ dateHidden: true }, { state: 'planned' as const }, { state: 'cancelled' as const }]) {
    const t = operationTimeline({ ...f, ...change })
    assert.deepEqual(t.events, [null, null, null, null])
    assert.equal(t.total, null)
    assert.equal(t.arrivalDeviation, null)
  }
  assert.equal(operationTimeline({ ...f, dateHidden: true }).scheduled, null)
})
