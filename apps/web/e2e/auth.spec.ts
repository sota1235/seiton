import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER, E2E_ORG } from './env'
import { SESSION_COOKIE_NAME, storageStateFor } from './session'

test.describe('未認証', () => {
  // 既定（playwright.config.ts）は認証済みのため、空の storageState で上書きする
  test.use({ storageState: { cookies: [], origins: [] } })

  test('保護ページにアクセスすると /login にリダイレクトされる', async ({ page }) => {
    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'seiton' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
  })

  test('ルートにアクセスすると /login にリダイレクトされる', async ({ page }) => {
    await page.goto('/')

    await expect(page).toHaveURL(/\/login$/)
  })

  test('個人の Google アカウントを拒否したときは、ログイン画面に理由が表示される', async ({ page }) => {
    // サインインのコールバックが拒否時に返すリダイレクト先（apps/web/src/lib/sign-in-callback.ts）。
    // Google の OAuth フロー自体は E2E では通さない
    await page.goto('/login?error=WorkspaceAccountRequired')

    await expect(
      page.getByText('個人の Google アカウントではサインインできません'),
    ).toBeVisible()
    // そのまま別のアカウントでやり直せる
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
  })

  test('無効化されたユーザーを拒否したときは、ログイン画面に理由が表示される', async ({ page }) => {
    // サインインのコールバックが拒否時に返すリダイレクト先（apps/web/src/lib/sign-in-callback.ts）
    await page.goto('/login?error=AccountDeactivated')

    // role="alert" は Next.js のルートアナウンサーにも付くため、文言で特定する
    await expect(
      page.getByText(
        'このアカウントは無効化されているため、サインインできません。組織の管理者にお問い合わせください。',
      ),
    ).toBeVisible()
    // 管理者に有効化してもらった後、そのままやり直せる
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
  })

  test('エラーが無いときは、ログイン画面にエラーを表示しない', async ({ page }) => {
    await page.goto('/login')

    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    await expect(page.getByText('サインインできません')).toHaveCount(0)
  })

  test('URL の error の値は画面にそのまま表示しない', async ({ page }) => {
    await page.goto('/login?error=%3Cb%3Einjected%3C%2Fb%3E')

    await expect(page.getByText('サインインできませんでした。もう一度お試しください。')).toBeVisible()
    await expect(page.getByText('injected')).toHaveCount(0)
  })

  test('保護 API はログインへのリダイレクトを返す', async ({ request }) => {
    const res = await request.get('/api/tasks', { maxRedirects: 0 })

    expect(res.status()).toBe(307)
    expect(res.headers()['location']).toContain('/login')
  })
})

test.describe('認証済み', () => {
  test('/login にアクセスすると /inbox にリダイレクトされる', async ({ page }) => {
    await page.goto('/login')

    await expect(page).toHaveURL(/\/inbox$/)
  })

  test('保護 API からタスク一覧を取得できる', async ({ request }) => {
    const res = await request.get('/api/tasks')

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body).toHaveProperty('tasks')
    expect(body).toHaveProperty('counts')
    expect(Array.isArray(body.tasks)).toBe(true)
  })
})

test.describe('セッションの期限', () => {
  // セッションはサインインから 7 日で失効する（apps/web/src/lib/session-token.ts の
  // SESSION_MAX_AGE_SECONDS）。使い続けていても延びない
  const DAY_SECONDS = 24 * 60 * 60
  const user = { ...E2E_MEMBER_USER, organizationId: E2E_ORG.id }
  const daysAgo = (days: number) => Math.floor(Date.now() / 1000) - days * DAY_SECONDS

  test('サインインから 7 日以内のセッションは使える', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      storageState: await storageStateFor(user, { signedInAt: daysAgo(6) }),
    })
    const page = await context.newPage()

    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/inbox$/)
    await context.close()
  })

  test('サインインから 7 日を過ぎたセッションは使えず、ログイン画面に戻る', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      storageState: await storageStateFor(user, { signedInAt: daysAgo(8) }),
    })
    const page = await context.newPage()

    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    // 期限切れのセッションの Cookie は、ブラウザから削除される
    const remaining = await context.cookies()
    expect(remaining.filter((cookie) => cookie.name === SESSION_COOKIE_NAME)).toEqual([])
    await context.close()
  })

  test('期限切れのセッションでは、保護 API も使えない', async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({
      baseURL,
      storageState: await storageStateFor(user, { signedInAt: daysAgo(8) }),
    })

    const res = await request.get('/api/tasks', { maxRedirects: 0 })

    expect(res.status()).toBe(307)
    expect(res.headers()['location']).toContain('/login')
    await request.dispose()
  })

  test('サインインの時刻を持たないセッション（この仕組みの導入前に発行されたもの）は使えない', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      storageState: await storageStateFor(user, { signedInAt: null }),
    })
    const page = await context.newPage()

    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/login$/)
    await context.close()
  })
})
