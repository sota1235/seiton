import { expect, test } from '@playwright/test'

test.describe('全ページ共通のレスポンスヘッダー', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('ページに noindex の robots メタタグと X-Robots-Tag ヘッダーが付与される', async ({
    page,
  }) => {
    const res = await page.goto('/docs')

    expect(res?.headers()['x-robots-tag']).toBe('noindex, nofollow')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    )
  })

  test('ログイン前の画面と API に、埋め込み防止などのセキュリティヘッダーが付与される', async ({ request }) => {
    for (const path of ['/login', '/api/health']) {
      const headers = (await request.get(path)).headers()
      expect(headers['content-security-policy']).toBe("frame-ancestors 'none'")
      expect(headers['x-frame-options']).toBe('DENY')
      expect(headers['x-content-type-options']).toBe('nosniff')
      expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    }
  })

  test('API レスポンスにも X-Robots-Tag ヘッダーが付与される', async ({ request }) => {
    const res = await request.get('/api/health')

    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow')
  })
})
