import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, request as playwrightRequest, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_BASE_URL, E2E_CLI_IAP_SERVICE_ACCOUNT, E2E_ORG } from './env'
import { uniqueName } from './helpers'

/** CLI の代わりに 127.0.0.1 で待ち受け、受け取ったコールバックの URL を返す */
async function startLoopbackServer() {
  let resolveCallback: (url: URL) => void
  const callback = new Promise<URL>((resolve) => {
    resolveCallback = resolve
  })
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end('<h1>CLI callback</h1>')
    if (url.pathname === '/callback') resolveCallback(url)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    port: (server.address() as AddressInfo).port,
    callback,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

function createLoginRequest(port: number) {
  const state = randomBytes(16).toString('base64url')
  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
  const query = new URLSearchParams({ port: String(port), state, code_challenge: codeChallenge, v: '2' })
  return { state, codeVerifier, path: `/cli/authorize?${query}` }
}

test.describe('CLI のブラウザログイン', () => {
  let tokenName: string

  test.beforeEach(() => {
    tokenName = uniqueName('cli')
  })

  // 途中で失敗しても有効なトークンを残さない（残ると上限に達し、以後の発行が失敗する）
  test.afterEach(async ({ request }) => {
    const res = await request.get('/api/settings/api-tokens')
    const { tokens } = (await res.json()) as { tokens: { id: string; name: string }[] }
    for (const token of tokens.filter((t) => t.name === tokenName)) {
      await request.delete(`/api/settings/api-tokens/${token.id}`)
    }
  })

  test('承認するとコードが CLI に渡り、一度だけトークンに交換できる', async ({ page }) => {
    const loopback = await startLoopbackServer()
    // CLI と同じく、セッション Cookie を持たないクライアント
    const cli = await playwrightRequest.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
    })
    try {
      const login = createLoginRequest(loopback.port)
      await page.goto(login.path)
      await expect(page.getByText(E2E_ADMIN_USER.email)).toBeVisible()
      await expect(page.getByText(E2E_ORG.name)).toBeVisible()
      await page.getByLabel('名前').fill(tokenName)
      await page.getByLabel('スコープ').selectOption({ label: '読み取りと書き込み' })
      await page.getByRole('button', { name: '承認' }).click()

      await expect(page.getByRole('heading', { name: 'CLI callback' })).toBeVisible()
      const callback = await loopback.callback
      expect(callback.searchParams.get('state')).toBe(login.state)
      // IAP の内側にある環境では、通過に使うサービスアカウントも渡す
      expect(callback.searchParams.get('iap_service_account')).toBe(E2E_CLI_IAP_SERVICE_ACCOUNT)
      const code = callback.searchParams.get('code')

      // code_verifier を知らなければ、コードだけでは交換できない
      const wrong = await cli.post('/api/cli/auth/exchange', {
        data: { code, codeVerifier: randomBytes(32).toString('base64url') },
      })
      expect(wrong.status()).toBe(400)
      expect(await wrong.json()).toMatchObject({ code: 'INVALID_CODE' })

      const data = { code, codeVerifier: login.codeVerifier }
      const exchanged = await cli.post('/api/cli/auth/exchange', { data })
      expect(exchanged.status(), await exchanged.text()).toBe(201)
      const login1 = (await exchanged.json()) as { accessToken: string; refreshToken: string }
      const getMe = (accessToken: string) =>
        cli.get('/api/me', { headers: { Authorization: `Bearer ${accessToken}` } })

      const me = await getMe(login1.accessToken)
      expect(await me.json()).toMatchObject({
        user: { id: E2E_ADMIN_USER.id },
        token: { name: tokenName, scope: 'write' },
      })

      const reused = await cli.post('/api/cli/auth/exchange', { data })
      expect(reused.status()).toBe(400)

      // 更新すると、前のアクセストークンは使えなくなる
      const refreshed = await cli.post('/api/cli/auth/refresh', { data: { refreshToken: login1.refreshToken, attemptId: 'a'.repeat(43) } })
      expect(refreshed.status(), await refreshed.text()).toBe(200)
      const login2 = (await refreshed.json()) as typeof login1
      expect((await getMe(login2.accessToken)).status()).toBe(200)
      expect(await (await getMe(login1.accessToken)).json()).toMatchObject({ code: 'TOKEN_INVALID' })

      // 更新しても一覧では 1 件のままで、失効するとどちらのトークンも使えなくなる
      await page.goto('/settings/api-tokens')
      const row = page.getByTestId('api-token-row').filter({ hasText: tokenName })
      await expect(row).toHaveCount(1)
      await expect(row).toContainText('CLI のログイン')
      await row.getByRole('button', { name: `${tokenName} を失効する` }).click()
      await page.getByRole('dialog').getByRole('button', { name: '失効する' }).click()
      await expect(row).toContainText('失効済み')

      expect(await (await getMe(login2.accessToken)).json()).toMatchObject({ code: 'TOKEN_REVOKED' })
      const rejected = await cli.post('/api/cli/auth/refresh', { data: { refreshToken: login2.refreshToken, attemptId: 'b'.repeat(43) } })
      expect(rejected.status()).toBe(401)
      expect(await rejected.json()).toMatchObject({ code: 'TOKEN_REVOKED' })
    } finally {
      await cli.dispose()
      loopback.close()
    }
  })

  test('キャンセルすると CLI に拒否を伝える', async ({ page }) => {
    const loopback = await startLoopbackServer()
    try {
      const login = createLoginRequest(loopback.port)
      await page.goto(login.path)
      await page.getByRole('button', { name: 'キャンセル' }).click()

      const callback = await loopback.callback
      expect(callback.searchParams.get('error')).toBe('access_denied')
      expect(callback.searchParams.get('state')).toBe(login.state)
      expect(callback.searchParams.has('code')).toBe(false)
    } finally {
      loopback.close()
    }
  })

  test('承認画面を開いている間にログインが切れたら、ログイン画面を経由して戻れる', async ({ page, context }) => {
    const { path } = createLoginRequest(51234)
    await page.goto(path)
    await expect(page.getByLabel('名前')).toHaveValue('seiton CLI')
    await context.clearCookies()
    await page.getByRole('button', { name: '承認' }).click()

    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    expect(new URL(page.url()).searchParams.get('callbackUrl')).toBe(path)
  })

  test('パラメータが不正なら承認できない', async ({ page }) => {
    await page.goto('/cli/authorize?port=80&state=x')

    await expect(page.getByText('このリンクは正しくないか', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: '承認' })).toBeHidden()
  })

  test('ログイン後に承認画面へ戻れるよう、元の URL を引き継ぐ', async ({ page, browser }) => {
    const { path } = createLoginRequest(51234)
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    try {
      const anonymous = await context.newPage()
      await anonymous.goto(new URL(path, E2E_BASE_URL).toString())
      await expect(anonymous.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
      expect(new URL(anonymous.url()).searchParams.get('callbackUrl')).toBe(path)
    } finally {
      await context.close()
    }

    // ログイン済みで同じログイン URL を開くと、承認画面に進む
    await page.goto(`/login?${new URLSearchParams({ callbackUrl: path })}`)
    await expect(page.getByRole('heading', { name: 'CLI のログインを承認' })).toBeVisible()
  })
})
