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

  test('ログイン前の画面・API・ログイン画面へのリダイレクトに、セキュリティヘッダーが付与される', async ({ request }) => {
    for (const path of ['/login', '/api/health', '/inbox']) {
      const headers = (await request.get(path, { maxRedirects: 0 })).headers()
      // ポリシーの中身は src/lib/security-headers.test.ts で確かめる
      expect(headers['content-security-policy'], path).toContain("default-src 'self'")
      expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'")
      expect(headers['x-frame-options'], path).toBe('DENY')
      expect(headers['x-content-type-options'], path).toBe('nosniff')
      expect(headers['referrer-policy'], path).toBe('strict-origin-when-cross-origin')
      expect(headers['strict-transport-security'], path).toBe('max-age=31536000')
      expect(headers['permissions-policy'], path).toBe('camera=(), microphone=(), geolocation=()')
      expect(headers['x-powered-by'], path).toBeUndefined()
    }
  })

  test('API レスポンスにも X-Robots-Tag ヘッダーが付与される', async ({ request }) => {
    const res = await request.get('/api/health')

    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow')
  })
})
