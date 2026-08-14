import { expect, test } from '@playwright/test'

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
