import { expect, test } from '@playwright/test'
import { E2E_INTERNAL_API_SECRET } from './env'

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

  test('ファビコンは、ログインしていなくても読み込める', async ({ page, request }) => {
    await page.goto('/login')

    for (const rel of ['icon', 'apple-touch-icon']) {
      const href = await page.locator(`link[rel="${rel}"]`).getAttribute('href')
      const res = await request.get(href!, { maxRedirects: 0 })

      expect(res.status(), rel).toBe(200)
      expect(res.headers()['content-type'], rel).toMatch(/^image\//)
    }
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
