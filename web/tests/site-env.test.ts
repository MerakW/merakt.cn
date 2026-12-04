import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolveSiteEnv, siteOrigin } from '../src/lib/site-env'
import { isSecureAuthCookie, resolveCsrfOrigins } from '../src/lib/security-config'
import robots from '../src/app/robots'

test('SITE_ENV accepts only production, beta or unset', () => {
  assert.equal(resolveSiteEnv(undefined), 'production')
  assert.equal(resolveSiteEnv(''), 'production')
  assert.equal(resolveSiteEnv('production'), 'production')
  assert.equal(resolveSiteEnv('beta'), 'beta')
  for (const value of ['Beta', 'staging', 'preview', '1']) assert.throws(() => resolveSiteEnv(value), /SITE_ENV/)
})

test('siteOrigin reads SERVER_URL and rejects paths or credentials', () => {
  const previous = process.env.SERVER_URL
  try {
    process.env.SERVER_URL = 'https://beta.merakt.cn'
    assert.equal(siteOrigin(), 'https://beta.merakt.cn')
    process.env.SERVER_URL = 'https://beta.merakt.cn/'
    assert.equal(siteOrigin(), 'https://beta.merakt.cn')
    for (const value of ['not a url', 'ftp://beta.merakt.cn', 'https://user:pass@beta.merakt.cn', 'https://beta.merakt.cn/admin', 'https://beta.merakt.cn/?x=1']) {
      process.env.SERVER_URL = value
      assert.throws(() => siteOrigin(), /SERVER_URL/)
    }
  } finally {
    if (previous === undefined) delete process.env.SERVER_URL
    else process.env.SERVER_URL = previous
  }
})

test('security config sets Secure cookies and CSRF allowlist per environment', () => {
  assert.equal(isSecureAuthCookie({ SERVER_URL: 'https://merakt.cn' }), true)
  assert.deepEqual(resolveCsrfOrigins({ SERVER_URL: 'https://merakt.cn' }), ['https://merakt.cn'])

  assert.equal(isSecureAuthCookie({}), false)
  assert.deepEqual(resolveCsrfOrigins({}), ['http://127.0.0.1:3000', 'http://localhost:3000'])

  assert.equal(isSecureAuthCookie({ LOCAL_PREVIEW: '1', SERVER_URL: 'http://192.168.1.10:3003' }), false)
  assert.deepEqual(resolveCsrfOrigins({ LOCAL_PREVIEW: '1', SERVER_URL: 'http://192.168.1.10:3003' }), [
    'http://192.168.1.10:3003',
    'http://127.0.0.1:3003',
    'http://localhost:3003',
  ])

  assert.equal(isSecureAuthCookie({ SITE_ENV: 'beta', SERVER_URL: 'https://beta.merakt.cn' }), true)
  assert.deepEqual(resolveCsrfOrigins({ SITE_ENV: 'beta', SERVER_URL: 'https://beta.merakt.cn' }), ['https://beta.merakt.cn'])
})

test('robots disallows internal routes in production and everything in beta', () => {
  const prod = robots()
  assert.ok(!Array.isArray(prod.rules))
  assert.equal(prod.rules.allow, '/')
  assert.ok(Array.isArray(prod.rules.disallow) && prod.rules.disallow.includes('/admin') && prod.rules.disallow.includes('/api'))
  assert.match(prod.sitemap as string, /\/sitemap\.xml$/)

  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import robots from './src/app/robots.ts'
    assert.deepEqual(robots(), { rules: { userAgent: '*', disallow: '/' } })
  `], { env: { ...process.env, SITE_ENV: 'beta', SERVER_URL: 'https://beta.merakt.cn' }, stdio: 'pipe' })
})
