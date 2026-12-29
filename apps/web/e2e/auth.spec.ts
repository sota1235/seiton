import { expect, test, type Browser, type TestInfo } from '@playwright/test'
import { decode } from 'next-auth/jwt'
import { E2E_ADMIN_USER, E2E_AUTH_SECRET, E2E_INTERNAL_API_SECRET, E2E_LOGIN_MEMBER_USER, type E2EUser } from './env'
import { createAuthenticatedStorageState, SESSION_COOKIE_NAME } from './global-setup'
import { uniqueName } from './helpers'

test.describe('未認証', () => {
  // 既定（playwright.config.ts）は認証済みのため、空の storageState で上書きする
  test.use({ storageState: { cookies: [], origins: [] } })

  test('保護ページにアクセスすると /login にリダイレクトされる', async ({ page }) => {
    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'seiton' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
  })

  test('入れる組織がない人には、ログイン画面で理由を伝える', async ({ page }) => {
    await page.goto('/login?error=NoOrganization')

    await expect(page.getByText('このアカウントで入れる組織がありません。', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
  })

  test('Internal API は、シークレットがあればセッションなしで届き、操作した人を求める', async ({ request }) => {
    const res = await request.get('/api/internal/teams', {
      maxRedirects: 0,
      headers: {
        Authorization: `Bearer ${E2E_INTERNAL_API_SECRET}`,
      },
    })

    // Slack のユーザーは外部への問い合わせで確かめるため、E2E ではその手前までを確かめる
    expect(res.status()).toBe(400)
    expect(await res.json()).toEqual({ error: 'x-slack-user-id header is required' })
  })
})

test.describe('認証済み', () => {
  test('/login にアクセスすると /inbox にリダイレクトされる', async ({ page }) => {
    await page.goto('/login')

    await expect(page).toHaveURL(/\/inbox$/)
  })
})

test.describe('セッションの期限', () => {
  // セッションは、ログインから 7 日で失効する（src/lib/session-token.ts）。使い続けても延びない
  const DAY_SECONDS = 24 * 60 * 60
  const nowSeconds = () => Math.floor(Date.now() / 1000)
  const daysAgo = (days: number) => nowSeconds() - days * DAY_SECONDS

  const LOGIN_REQUIRED_MESSAGE = 'ログインが切れています。別のタブでログインし直してから、やり直してください'

  /** signedInAt にログインした人のブラウザ。null は、ログインの時刻を持たないセッション */
  async function contextSignedInAt(
    browser: Browser,
    testInfo: TestInfo,
    signedInAt: number | null,
    user: E2EUser = E2E_LOGIN_MEMBER_USER,
  ) {
    const statePath = testInfo.outputPath('session.json')
    await createAuthenticatedStorageState(user, statePath, { signedInAt })
    return browser.newContext({ storageState: statePath })
  }

  test('ログインから 7 日以内のセッションは使え、使っても期限は延びない', async ({ browser }, testInfo) => {
    const signedInAt = daysAgo(6)
    const context = await contextSignedInAt(browser, testInfo, signedInAt)
    const page = await context.newPage()

    await page.goto('/teams')

    await expect(page.getByRole('heading', { name: 'Teams' })).toBeVisible()
    // アクセスのたびに、Cookie は 7 日の期限で発行し直される
    const cookie = (await context.cookies()).find(({ name }) => name === SESSION_COOKIE_NAME)
    expect(cookie?.expires).toBeGreaterThan(nowSeconds() + 6 * DAY_SECONDS)
    expect(cookie?.expires).toBeLessThan(nowSeconds() + 8 * DAY_SECONDS)
    // ログインの時刻は変わらない。ここが今の時刻になると、使い続ける限り失効しなくなる
    const claims = await decode({ token: cookie?.value, secret: E2E_AUTH_SECRET, salt: SESSION_COOKIE_NAME })
    expect(claims?.signedInAt).toBe(signedInAt)
    await context.close()
  })

  test('ログインから 7 日を過ぎたセッションは使えず、ログイン画面に戻る', async ({ browser }, testInfo) => {
    const context = await contextSignedInAt(browser, testInfo, daysAgo(8))
    const page = await context.newPage()

    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    // 期限切れのセッションの Cookie は、ブラウザから消える
    expect((await context.cookies()).filter(({ name }) => name === SESSION_COOKIE_NAME)).toEqual([])
    await context.close()
  })

  test('期限切れのセッションでは、API はログイン画面へ送らずに 401 を返す', async ({ browser }, testInfo) => {
    const context = await contextSignedInAt(browser, testInfo, daysAgo(8))

    const res = await context.request.get('/api/users', { maxRedirects: 0 })

    expect(res.status()).toBe(401)
    expect(await res.json()).toEqual({ error: LOGIN_REQUIRED_MESSAGE, code: 'LOGIN_REQUIRED' })
    await context.close()
  })

  test('画面を開いたまま期限が切れても、保存できたようには見えない。理由が出て入力が残り、ログインし直すと保存できる', async ({
    page,
    browser,
  }, testInfo) => {
    const name = uniqueName('Team')
    const messages: string[] = []
    page.on('dialog', async (alert) => {
      messages.push(alert.message())
      await alert.accept()
    })
    await page.goto('/teams')
    await page.getByRole('button', { name: 'チームを作成' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('例: Platform').fill(name)

    // 保存のリクエストにだけ、期限切れのセッションへの応答を返す。画面の Cookie を期限切れのものに差し替える方法では、
    // 先に出ていたリクエストの応答が Cookie を発行し直して元に戻すことがあり、結果が安定しない。
    // fetch と同じようにリダイレクトを追うので、ログイン画面へ送る作りに戻ると 200 になり、保存できたように見える
    const expired = await contextSignedInAt(browser, testInfo, daysAgo(8), E2E_ADMIN_USER)
    await page.route('**/api/teams', async (route) => {
      const request = route.request()
      const response = await expired.request.fetch(request.url(), {
        method: request.method(),
        headers: { 'content-type': 'application/json' },
        data: request.postData(),
      })
      await route.fulfill({ status: response.status(), contentType: 'application/json', body: await response.text() })
    })
    await dialog.getByRole('button', { name: '作成する' }).click()

    await expect.poll(() => messages).toEqual([LOGIN_REQUIRED_MESSAGE])
    await expect(dialog.getByPlaceholder('例: Platform')).toHaveValue(name)

    // 別のタブでログインし直した。同じ画面から、そのまま保存できる
    await page.unroute('**/api/teams')
    await dialog.getByRole('button', { name: '作成する' }).click()

    await expect(dialog).toBeHidden()
    await expect(page.getByText(name, { exact: true })).toBeVisible()
    expect(messages).toHaveLength(1)
    await expired.close()
  })

  test('ログインの時刻を持たないセッション（期限の仕組みを入れる前に発行したもの）は使えない', async ({
    browser,
  }, testInfo) => {
    const context = await contextSignedInAt(browser, testInfo, null)
    const page = await context.newPage()

    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    await context.close()
  })
})
