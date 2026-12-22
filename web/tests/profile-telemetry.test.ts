import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearGitHubProfileCache,
  fetchGitHubProfile,
  parseGitHubPayloads,
} from '../src/lib/github-profile'
import {
  clearPaddockStatusCache,
  fetchPaddockStatus,
  parseUptimeKumaPayloads,
} from '../src/lib/paddock-status'

test('parseUptimeKumaPayloads parses monitors, heartbeats and ping', () => {
  const page = {
    publicGroupList: [
      {
        name: 'Public',
        monitorList: [
          { id: 3, name: '数字围场 · 主站' },
          { id: 1, name: 'DSM · NAS' },
        ],
      },
    ],
  }
  const hb = {
    heartbeatList: {
      '3': [{ status: 1, ping: 120 }, { status: 1, ping: 100 }],
      '1': [{ status: 0, ping: null }],
    },
    uptimeList: { '3_24': 1, '1_24': 0.5 },
  }
  const parsed = parseUptimeKumaPayloads(page, hb)
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].status, 'up')
  assert.equal(parsed[0].pingMs, 100)
  assert.equal(parsed[0].uptime24h, 100)
  assert.deepEqual(parsed[0].recentBeats, ['up', 'up'])
  assert.equal(parsed[1].status, 'down')
  assert.equal(parsed[1].pingMs, null)
})

test('fetchPaddockStatus caches and falls back cleanly on error', async () => {
  clearPaddockStatusCache()
  let calls = 0
  const fetcher = async (url: string) => {
    calls += 1
    if (url.includes('/heartbeat/')) {
      return { heartbeatList: { '3': [{ status: 1, ping: 42 }] }, uptimeList: { '3_24': 1 } }
    }
    return { publicGroupList: [{ monitorList: [{ id: 3, name: 'Main' }] }] }
  }
  const res = await fetchPaddockStatus({ fetcher })
  assert.equal(res.overall, 'operational')
  assert.equal(res.onlineCount, 1)
  assert.equal(res.avgPingMs, 42)
  assert.equal(calls, 2)

  const cached = await fetchPaddockStatus({ fetcher })
  assert.equal(cached.cached, true)
  assert.equal(calls, 2)

  clearPaddockStatusCache()
  const failed = await fetchPaddockStatus({
    fetcher: async () => {
      throw new Error('offline')
    },
  })
  assert.equal(failed.overall, 'unavailable')
})

test('parseGitHubPayloads & fetchGitHubProfile extract repos and latest active non-fork', async () => {
  clearGitHubProfileCache()
  const user = { login: 'MerakW', public_repos: 18, followers: 25, html_url: 'https://github.com/MerakW' }
  const repos = [
    { name: 'some-fork', html_url: 'https://github.com/MerakW/some-fork', language: 'Python', stargazers_count: 1, pushed_at: '2026-12-20T00:00:00Z', fork: true },
    { name: 'merakt.cn', html_url: 'https://github.com/MerakW/merakt.cn', language: 'TypeScript', stargazers_count: 12, pushed_at: '2026-12-19T00:00:00Z', fork: false },
  ]
  const parsed = parseGitHubPayloads(user, repos)
  assert.ok(parsed)
  assert.equal(parsed.publicRepos, 18)
  assert.equal(parsed.totalStars, 13)
  assert.equal(parsed.latestRepo?.name, 'merakt.cn')

  const live = await fetchGitHubProfile({
    fetcher: async url => (url.includes('/repos') ? repos : user),
    textFetcher: async () =>
      '<h2> 412 contributions in the last year </h2><td data-date="2026-12-18" data-level="3"></td><td data-date="2026-12-19" data-level="1"></td>',
  })
  assert.equal(live.status, 'ok')
  assert.equal(live.latestRepo?.language, 'TypeScript')
  assert.equal(live.totalContributions, 412)
  assert.equal(live.contributions.length, 2)
  assert.equal(live.contributions[0].level, 3)
})

test('normalizeManualLocation resolves airport fallback and validates bounds', async () => {
  const { normalizeManualLocation } = await import('../src/lib/profile-location')
  const fromIata = normalizeManualLocation({ iata: 'NRT', note: 'Tokyo trip' })
  assert.ok(fromIata)
  assert.equal(fromIata.iata, 'NRT')
  assert.ok(fromIata.city.length > 0)
  assert.equal(fromIata.note, 'Tokyo trip')

  const invalid = normalizeManualLocation({ city: 'Nowhere', latitude: 200, longitude: 0 })
  assert.equal(invalid, null)
})
