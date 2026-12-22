import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearBoincStatsCache,
  DEFAULT_BOINC_NODE,
  fetchBoincStats,
  parseAsteroidsUserXml,
  parseFreeDcRows,
} from '../src/lib/boinc'

const SAMPLE_XML = `<?xml version="1.0" encoding="ISO-8859-1" ?>
<user>
  <id>1468524</id>
  <cpid>4e3b86754d3a32ce386a6069114201c7</cpid>
  <create_time>1794378844</create_time>
  <name>merak</name>
  <total_credit>145407.28743254425</total_credit>
  <expavg_credit>2191.501557</expavg_credit>
  <expavg_time>1797772802.855329</expavg_time>
</user>`

const SAMPLE_FREEDC = {
  sEcho: 0,
  iTotalRecords: 1,
  iTotalDisplayRecords: 100,
  aaData: [
    [
      null, '', '145407.287433', '0', '0', '0', '2191.501557', '3522.88',
      null, ' ', null, null, '595553', '595553', '14786', '14786', '7', '7',
      '', '2065.19', '89958.29', '1794378844', '20768', 'Combined', null,
    ],
    [
      null, 'ast', '145407.287433', '120', '0', '2400', '2191.50', '3331.78',
      '0', '0', '31560', '31560', '44870', '44870', '612', '612', '3', '3',
      '', '2065.19', '89958.29', '1794378844', '20768', 'Asteroids@Home', '1468524',
    ],
  ],
}

test('parseAsteroidsUserXml parses valid BOINC user XML', () => {
  const parsed = parseAsteroidsUserXml(SAMPLE_XML)
  assert.ok(parsed)
  assert.equal(parsed.userId, '1468524')
  assert.equal(parsed.cpid, DEFAULT_BOINC_NODE.cpid)
  assert.equal(parsed.username, 'merak')
  assert.ok(parsed.totalCredit !== null && Math.round(parsed.totalCredit) === 145407)
  assert.ok(parsed.rac !== null && Math.round(parsed.rac) === 2192)
  assert.ok(parsed.lastCreditAt?.endsWith('Z'))
  assert.ok(parsed.joinedAt?.endsWith('Z'))
  assert.equal(parseAsteroidsUserXml('<error>not found</error>'), null)
})

test('parseFreeDcRows extracts project and combined rank metrics', () => {
  const parsed = parseFreeDcRows(SAMPLE_FREEDC)
  assert.ok(parsed)
  assert.equal(parsed.projectRank, 44870)
  assert.equal(parsed.globalRank, 595553)
  assert.equal(parsed.todayCredit, 120)
  assert.equal(parsed.yesterdayCredit, 2400)
  assert.equal(Math.round(parsed.last28Credit!), 89958)
  assert.equal(parsed.userId, '1468524')
  assert.equal(parseFreeDcRows({ aaData: [] }), null)
})

test('fetchBoincStats merges XML and Free-DC, caches, and degrades gracefully', async () => {
  clearBoincStatsCache()
  let calls = 0
  const fetcher = async (url: string) => {
    calls += 1
    if (url.includes('asteroidsathome.net')) return SAMPLE_XML
    if (url.includes('stats.free-dc.org')) return JSON.stringify(SAMPLE_FREEDC)
    throw new Error('unexpected url')
  }

  const fresh = await fetchBoincStats({ fetcher })
  assert.equal(fresh.status, 'active')
  assert.equal(fresh.cached, false)
  assert.deepEqual(fresh.sources, ['asteroids@home', 'free-dc'])
  assert.equal(fresh.projectRank, 44870)
  assert.equal(fresh.globalRank, 595553)
  assert.equal(calls, 2)

  const cached = await fetchBoincStats({ fetcher })
  assert.equal(cached.cached, true)
  assert.equal(calls, 2)

  clearBoincStatsCache()
  const fallback = await fetchBoincStats({
    fetcher: async () => {
      throw new Error('network down')
    },
  })
  assert.equal(fallback.status, 'unavailable')
  assert.equal(fallback.totalCredit, null)
  assert.equal(fallback.cpid, DEFAULT_BOINC_NODE.cpid)
})
