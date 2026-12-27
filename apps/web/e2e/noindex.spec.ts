import { expect, test } from '@playwright/test'

test.describe('検索エンジンのインデックス抑止', () => {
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

  test('API レスポンスにも X-Robots-Tag ヘッダーが付与される', async ({ request }) => {
    const res = await request.get('/api/health')

    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow')
  })
})
