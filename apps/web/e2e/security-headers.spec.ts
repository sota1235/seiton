import { expect, test, type Page } from '@playwright/test'
import { E2E_ADMIN_USER } from './env'
import { seedIntegrationOnly, uniqueName } from './helpers'

/**
 * セキュリティ関連のレスポンスヘッダー（src/lib/security-headers.ts）。
 * ポリシーの中身は単体テストで確かめ、ここでは「実際のレスポンスに付いていること」と
 * 「ポリシーが画面を壊していないこと」を確かめる。
 */

type CspWindow = Window & { __cspViolations: string[] }

/** ブラウザが報告する CSP 違反を、ページの読み込み前から記録する */
async function recordCspViolations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const target = window as unknown as CspWindow
    target.__cspViolations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      target.__cspViolations.push(`${event.effectiveDirective}: ${event.blockedURI}`)
    })
  })
}

function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as CspWindow).__cspViolations)
}

test.describe('セキュリティ関連のレスポンスヘッダー', () => {
  test('ページに CSP などのヘッダーが付き、X-Powered-By は付かない', async ({ page }) => {
    const res = await page.goto('/users')
    const headers = res?.headers() ?? {}

    expect(headers['content-security-policy']).toContain("default-src 'self'")
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(headers['content-security-policy']).toContain("object-src 'none'")
    expect(headers['x-frame-options']).toBe('DENY')
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['strict-transport-security']).toBe('max-age=31536000')
    expect(headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()')
    expect(headers['x-powered-by']).toBeUndefined()
  })

  test('API レスポンスにも付く', async ({ request }) => {
    const res = await request.get('/api/users')

    expect(res.status()).toBe(200)
    expect(res.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(res.headers()['x-content-type-options']).toBe('nosniff')
    expect(res.headers()['x-powered-by']).toBeUndefined()
  })

  test('主要な画面は、ポリシーに違反するリソースを読み込まない', async ({ page }) => {
    await recordCspViolations(page)

    // 違反があるとブラウザがスクリプトやスタイルを黙って遮断し、画面の一部だけが動かなくなる
    for (const path of ['/inbox', '/inventory', '/integrations', '/teams', '/notes', '/policies', '/settings/services', '/docs']) {
      await page.goto(path)
      expect(await cspViolations(page), path).toEqual([])
    }

    // クライアント側で取得したデータの描画まで進んだ状態でも違反がない
    await page.goto('/users')
    await expect(page.getByRole('cell', { name: E2E_ADMIN_USER.email })).toBeVisible()
    expect(await cspViolations(page)).toEqual([])
  })

  test('インテグレーション詳細は、eval を使うコードを読み込まない', async ({ page }) => {
    // 以前は名前変更ダイアログ経由で node:crypto のポリフィルが配信され、読み込み時に eval を試していた
    const displayName = uniqueName('CspCheck')
    const { integrationId } = await seedIntegrationOnly(displayName)
    await recordCspViolations(page)

    await page.goto(`/integrations/${integrationId}`)

    await expect(page.getByRole('heading', { name: displayName })).toBeVisible()
    expect(await cspViolations(page)).toEqual([])
  })
})

test.describe('セキュリティ関連のレスポンスヘッダー（未認証）', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('ログインへのリダイレクトにも付く', async ({ request }) => {
    const res = await request.get('/users', { maxRedirects: 0 })

    expect(res.status()).toBe(307)
    expect(res.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(res.headers()['x-frame-options']).toBe('DENY')
  })

  test('ログイン画面は、ポリシーに違反するリソースを読み込まない', async ({ page }) => {
    await recordCspViolations(page)

    await page.goto('/login')

    await expect(page.getByRole('button', { name: 'Google でサインイン' })).toBeVisible()
    expect(await cspViolations(page)).toEqual([])
  })
})
