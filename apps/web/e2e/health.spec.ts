import { expect, test } from '@playwright/test'

test.describe('/api/health', () => {
  test('認証なしで 200 と status: ok を返す', async ({ request }) => {
    const res = await request.get('/api/health')

    expect(res.status()).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok' })
  })
})
