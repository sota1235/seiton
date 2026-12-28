import { expect, test } from '@playwright/test'

// ボディは対象を探すより先に読むため、ID は存在しなくてよい
const ROUTES = [
  { name: 'withAuth が読むルート', method: 'POST', path: '/api/teams' },
  { name: '自分で読むルート', method: 'PATCH', path: '/api/integrations/not-found' },
]

for (const { name, method, path } of ROUTES) {
  test(`JSON として読めないボディは 400 で拒否する（${name}）`, async ({ request }) => {
    const res = await request.fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      // 文字列で渡すと Playwright が JSON に変換するため、バイト列で送る
      data: Buffer.from('{"name":'),
    })

    expect(res.status()).toBe(400)
    expect((await res.json()).code).toBe('INVALID_JSON')
  })
}
