import assert from 'node:assert/strict'
import test from 'node:test'
import { clientIP, createRateLimiter, garageMail, hashPassword, hashToken, newToken, normalEmail, readSession, sessionToken, validPassword, verifyPassword } from '../src/lib/pit-garage'

test('garage passwords are salted scrypt hashes and verify only the right password', async () => {
  const one = await hashPassword('correct horse'), two = await hashPassword('correct horse')
  assert.match(one, /^scrypt\$16384\$8\$1\$[\w-]{22}\$[\w-]{86}$/)
  assert.notEqual(one, two)
  assert.equal(await verifyPassword('correct horse', one), true)
  assert.equal(await verifyPassword('correct hors', one), false)
  assert.equal(await verifyPassword('correct horse', null), false)
  assert.equal(await verifyPassword('correct horse', 'plain-text'), false)
  assert.equal(validPassword('1234567'), false); assert.equal(validPassword('12345678'), true); assert.equal(validPassword('x'.repeat(129)), false)
  assert.equal(normalEmail(' YX@Example.COM '), 'yx@example.com'); assert.equal(normalEmail('not-an-email'), null)
})

test('garage sessions are signed, versioned and expire', () => {
  const now = Date.parse('2026-11-08T00:00:00Z'), token = sessionToken('secret-a', { id: 12, sessionVersion: 3 }, now)
  assert.deepEqual(readSession('secret-a', token, now + 1000), { id: 12, version: 3 })
  assert.equal(readSession('secret-b', token, now), null)
  assert.equal(readSession('secret-a', token.replace(/^12\./, '13.'), now), null)
  assert.equal(readSession('secret-a', token, now + 8 * 86400000), null)
  assert.equal(readSession('secret-a', undefined, now), null)
  assert.equal(readSession('secret-a', 'garbage', now), null)
})

test('garage mails keep one-time tokens in the fragment and escape names', () => {
  const token = newToken()
  assert.match(token, /^[\w-]{43}$/); assert.notEqual(hashToken(token), token)
  const mail = garageMail('invite', { tla: 'AST', name: '<b>Aster</b>' }, `https://merakt.cn/pit-lane/garage#invite=${token}`)
  assert.match(mail.subject, /AST/)
  assert.ok(mail.text.includes(`#invite=${token}`))
  assert.ok(!mail.html.includes('<b>Aster</b>') && mail.html.includes('&#60;b&#62;Aster'))
  assert.match(garageMail('approved', { tla: 'AST', name: 'Aster' }, 'https://merakt.cn/pit-lane/garage').text, /已通过/)
})

test('garage mails carry the race-control styling, livery and a safe fallback colour', () => {
  const now = Date.parse('2026-11-08T06:32:00Z')
  const approved = garageMail('approved', { tla: 'AST', name: 'Aster', teamColor: '#e8303b', bay: 3 }, 'https://merakt.cn/pit-lane/garage', now)
  assert.match(approved.html, /GREEN FLAG/); assert.match(approved.html, /BAY P03/); assert.match(approved.html, /#e8303b/)
  assert.match(approved.text, /2026-11-08 14:32 UTC\+8|BAY 车位\s+P03/)
  assert.ok(approved.html.includes('https://merakt.cn/pit-lane"'))
  const reset = garageMail('reset', { tla: 'AST', name: 'Aster', teamColor: 'red;background:url(x)' }, 'https://merakt.cn/pit-lane/garage#reset=t', now)
  assert.match(reset.html, /YELLOW FLAG/); assert.match(reset.text, /2026-11-08 14:32 UTC\+8/)
  assert.ok(!reset.html.includes('url(x)') && reset.html.includes('#2349ed'))
})

test('applicant notices: receipt carries the ticket, results reflect the decision', () => {
  const now = Date.parse('2026-11-08T06:32:00Z'), friend = { tla: 'AST', name: 'Aster', teamColor: '#e8303b' }
  const received = garageMail('received', friend, 'https://merakt.cn/pit-lane?ticket=PIT-AST-7K3QZ9#stewards', now, { ticket: 'PIT-AST-7K3QZ9', notify: true })
  assert.match(received.subject, /申请已受理/); assert.ok(received.html.includes('PIT-AST-7K3QZ9') && received.text.includes('PIT-AST-7K3QZ9'))
  assert.match(received.text, /审核有结果后/)
  assert.match(garageMail('received', friend, 'https://merakt.cn/pit-lane', now, { account: true }).text, /登录车队后台/)
  assert.match(garageMail('live', { ...friend, bay: 4 }, 'https://merakt.cn/pit-lane', now).html, /BAY P04/)
  const rejected = garageMail('rejected', friend, 'https://merakt.cn/pit-lane#stewards', now, { note: '<i>互链未找到</i>' })
  assert.match(rejected.text, /干事备注：<i>互链未找到<\/i>/); assert.ok(!rejected.html.includes('<i>互链'))
})

test('clientIP ignores spoofed cf-connecting-ip by default and rate limiter evicts oldest without wiping active buckets', () => {
  const headers = new Headers({
    'cf-connecting-ip': '203.0.113.99',
    'x-real-ip': '198.51.100.12',
    'x-forwarded-for': '198.51.100.12, 10.0.0.1',
  })
  assert.equal(clientIP(headers, false), '198.51.100.12')
  assert.equal(clientIP(headers, true), '203.0.113.99')
  assert.equal(clientIP(new Headers({ 'x-forwarded-for': '192.0.2.5, 10.0.0.2' }), false), '192.0.2.5')
  assert.equal(clientIP(new Headers(), false), 'local')

  const limited = createRateLimiter(3)
  assert.equal(limited('a', 2, 60_000, 1000), false)
  assert.equal(limited('b', 2, 60_000, 1000), false)
  assert.equal(limited('c', 2, 60_000, 1000), false)
  assert.equal(limited('a', 2, 60_000, 1100), false)
  // Adding bucket d evicts oldest-untouched bucket b, while bucket a keeps its count and blocks at max=2.
  assert.equal(limited('d', 2, 60_000, 1200), false)
  assert.equal(limited('a', 2, 60_000, 1300), true)
})
