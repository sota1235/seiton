import { expect, test } from '@playwright/test'

const CLIENT_HEADER = { 'x-seiton-client': 'extension' }
// @seiton/shared の DEFAULT_EXTENSION_ID（Playwright は ESM のみの同パッケージを実行時に読み込めない）
const EXTENSION_ORIGIN = 'chrome-extension://ooekohaokclpmkoofgilidblkdekfceb'

test.describe('Chrome 拡張用 API', () => {
  test('環境変数で許可リストを設定しなくても、配布している拡張から呼び出せる', async ({ request }) => {
    // Chrome は拡張からの GET に Origin を付けない
    const session = await request.get('/api/extension/session', { headers: CLIENT_HEADER })
    expect(session.status()).toBe(200)

    // Origin の検査を通り、入力の検証まで届く
    const preview = await request.post('/api/extension/sync/preview', {
      headers: { ...CLIENT_HEADER, Origin: EXTENSION_ORIGIN },
      data: {},
    })
    expect(preview.status()).toBe(400)
  })

  test('許可していない Origin と、Origin のない書き込みを拒否する', async ({ request }) => {
    for (const headers of [CLIENT_HEADER, { ...CLIENT_HEADER, Origin: 'https://evil.example.com' }]) {
      const res = await request.post('/api/extension/sync/apply', { headers, data: {} })
      expect(res.status()).toBe(403)
      expect(await res.json()).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' })
    }
  })

  test.describe('未ログイン', () => {
    test.use({ storageState: { cookies: [], origins: [] } })

    test('ログイン画面へリダイレクトせず 401 を返す', async ({ request }) => {
      const res = await request.get('/api/extension/session', { headers: CLIENT_HEADER, maxRedirects: 0 })
      expect(res.status()).toBe(401)
    })
  })
})
