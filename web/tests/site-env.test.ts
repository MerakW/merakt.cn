import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSiteEnv, siteOrigin } from '../src/lib/site-env'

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
