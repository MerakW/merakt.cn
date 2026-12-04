import test from 'node:test'
import assert from 'node:assert/strict'
import { findAirportByCode, popularAirports, searchAirports } from '../src/lib/flights/airport-search'
import { GET as getAirports } from '../src/app/(frontend)/api/airports/route'

test('findAirportByCode normalizes IATA input and rejects invalid codes', () => {
  const hgh = findAirportByCode(' hgh ')
  assert.ok(hgh)
  assert.equal(hgh.iata, 'HGH')
  assert.ok(hgh.city)
  assert.equal(findAirportByCode('INVALID'), null)
  assert.equal(findAirportByCode('12A'), null)
})

test('popularAirports returns defaults and appends a valid extra code without duplicates', () => {
  const base = popularAirports()
  assert.equal(base.length, 6)
  assert.deepEqual(base.map(a => a.iata), ['PEK', 'PKX', 'PVG', 'CAN', 'SZX', 'HGH'])

  const same = popularAirports('hgh')
  assert.equal(same.length, 6)

  const withExtra = popularAirports('hnd')
  assert.equal(withExtra.length, 7)
  assert.equal(withExtra.at(-1)?.iata, 'HND')
})

test('searchAirports ranks exact IATA first, handles city/name matches, and returns popular on empty query', () => {
  assert.deepEqual(searchAirports('').map(a => a.iata), ['PEK', 'PKX', 'PVG', 'CAN', 'SZX', 'HGH'])

  const exact = searchAirports('hgh', 5)
  assert.equal(exact[0]?.iata, 'HGH')

  const prefix = searchAirports('pk', 25)
  assert.ok(prefix.some(a => a.iata === 'PKX'))
  assert.ok(prefix[0]?.iata.startsWith('PK'))

  const byCity = searchAirports('Tokyo', 10)
  assert.ok(byCity.some(a => a.iata === 'HND' || a.iata === 'NRT'))
})

test('/api/airports handles ?q=, ?code=, and 404 for unknown codes', async () => {
  const queryRes = await getAirports(new Request('https://merakt.cn/api/airports?q=HGH'))
  assert.equal(queryRes.status, 200)
  const queryBody = await queryRes.json() as { airports: { iata: string }[] }
  assert.equal(queryBody.airports[0]?.iata, 'HGH')

  const codeRes = await getAirports(new Request('https://merakt.cn/api/airports?code=sin'))
  assert.equal(codeRes.status, 200)
  const codeBody = await codeRes.json() as { airport: { iata: string } }
  assert.equal(codeBody.airport.iata, 'SIN')

  const missingRes = await getAirports(new Request('https://merakt.cn/api/airports?code=ZZZ'))
  assert.equal(missingRes.status, 404)
})
