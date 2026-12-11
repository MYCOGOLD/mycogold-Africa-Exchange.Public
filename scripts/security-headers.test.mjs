import assert from 'node:assert/strict'
import test from 'node:test'
import config from '../next.config.mjs'

test('Next.js sends the baseline security headers on every route', async () => {
  assert.equal(config.poweredByHeader, false)

  const rules = await config.headers()
  const rule = rules.find(({ source }) => source === '/(.*)')
  assert.ok(rule, 'security headers must apply to every route')

  const headers = new Map(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]))
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
  assert.equal(headers.get('x-frame-options'), 'DENY')
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  assert.equal(headers.get('strict-transport-security'), 'max-age=63072000')
  assert.equal(headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=(self)')
})
