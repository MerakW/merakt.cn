import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createFeed } from '../src/lib/public-telemetry'
import { GET as boinc } from '../src/app/(frontend)/api/boinc/route'
import { GET as weather } from '../src/app/(frontend)/api/metar/route'
import { GET as status } from '../src/app/(frontend)/api/paddock-status/route'
import { GET as github } from '../src/app/(frontend)/api/github/route'

test('server warms once, refreshes without visits, and keeps the original timestamp on failure', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 1000 })
  let count = 0
  const result = (value: number) => ({ value, fetchedAt: new Date().toISOString(), cached: false })
  const feed = createFeed(1000, async () => result(++count <= 2 ? count : 0), v => v.value > 0, () => result(0))

  assert.equal(feed.read().value, 0)
  assert.equal(count, 0)
  feed.start()
  feed.start()
  assert.equal(feed.read().value, 0)
  await Promise.all([feed.refresh(), feed.refresh()])
  assert.equal(count, 1)
  assert.equal(feed.read().value, 1)

  t.mock.timers.tick(1000)
  assert.equal(count, 2)
  assert.equal(feed.read().value, 1)
  await feed.refresh()
  const last = feed.read()
  assert.equal(last.value, 2)
  assert.equal(last.cached, true)
  t.mock.timers.tick(1000)
  await feed.refresh()
  assert.deepEqual(feed.read(), last)
  t.mock.timers.tick(2000)
  assert.equal(feed.read().value, 0)
  await feed.refresh()
})

test('public endpoints never call upstream on cold reads and manual ZSHC refresh updates the shared snapshot', async t => {
  const old = process.env.PIT_LANE_METAR
  delete process.env.PIT_LANE_METAR
  t.after(() => {
    if (old === undefined) delete process.env.PIT_LANE_METAR
    else process.env.PIT_LANE_METAR = old
  })
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('ZSHC 031300Z 08008KT CAVOK 20/12 Q1017 NOSIG'))
  const request = (path: string) => new Request('https://merakt.cn/api/' + path)
  for (const [path, get] of Object.entries({ boinc, metar: weather, 'paddock-status': status, github })) {
    const response = await get(request(path))
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(response.status, 200)
  }
  assert.equal(upstream.mock.callCount(), 0)
  const fresh = await (await weather(request('metar?station=ZSHC&refresh=1'))).json()
  const cached = await (await weather(request('metar'))).json()
  assert.ok(fresh.metarRaw)
  assert.equal(cached.metarRaw, fresh.metarRaw)
  assert.equal(cached.cached, true)
  assert.equal(upstream.mock.callCount(), 1)
})
