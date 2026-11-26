import test from 'node:test'
import { execFileSync } from 'node:child_process'

test('Beta rejects production origins and external integrations despite configured credentials', () => {
  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import { siteOrigin } from './src/lib/site-env.ts'
    import { lookupFlight, pushCalibration } from './src/lib/flights/sync-provider.ts'
    let requests = 0
    globalThis.fetch = async () => { requests++; throw new Error('Unexpected network request') }
    for (const origin of ['', 'https://merakt.cn', 'https://www.merakt.cn']) {
      process.env.SERVER_URL = origin
      assert.throws(() => siteOrigin(), /SERVER_URL/)
    }
    process.env.SERVER_URL = 'https://beta.merakt.cn'
    assert.equal(siteOrigin(), process.env.SERVER_URL)
    await assert.rejects(lookupFlight({ flight_number: 'MU9191' }), { code: 'beta-disabled' })
    await assert.rejects(pushCalibration('MU9191', '1'), { code: 'beta-disabled' })
    assert.equal(requests, 0)
  `], { env: { ...process.env, SITE_ENV: 'beta', SERVER_URL: 'https://beta.merakt.cn', BARK_KEY: 'test-key' }, stdio: 'pipe' })
})
