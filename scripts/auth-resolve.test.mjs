import assert from 'node:assert/strict'
import test from 'node:test'
import { POST } from '../app/api/auth/resolve/route.ts'

test('legacy phone resolver cannot disclose account email addresses', async () => {
  const response = await POST(new Request('https://example.test/api/auth/resolve', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: '+254700000000' }),
  }))

  assert.equal(response.status, 410)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { error: 'PHONE_LOGIN_UNAVAILABLE' })
})
