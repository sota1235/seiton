import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER } from './env'

test.describe('ダッシュボードシェル', () => {
  test('サイドバーのナビゲーションとログインユーザーのメールアドレスが表示される', async ({
    page,
  }) => {
    await page.goto('/inbox')

    await expect(page).toHaveURL(/\/inbox$/)
    for (const label of [
      'Task',
      'Inventory',
      'Notes',
      'Teams',
      'Users',
      'Integrations',
      'Settings',
    ]) {
      await expect(page.getByRole('link', { name: label, exact: true })).toBeVisible()
    }
    await expect(page.getByText(E2E_ADMIN_USER.email).first()).toBeVisible()
  })

  test('サイドバーの項目が「組織」と「管理」に分かれている', async ({ page }) => {
    await page.goto('/inbox')

    const nav = page.getByRole('navigation')
    await expect(nav.getByRole('group', { name: '組織' }).getByRole('link')).toHaveText(['Teams', 'Users'])
    await expect(nav.getByRole('group', { name: '管理' }).getByRole('link')).toHaveText(['Integrations', 'Settings'])
  })

  test('サイドバーから Inventory に遷移できる', async ({ page }) => {
    await page.goto('/inbox')
    await page.getByRole('link', { name: 'Inventory', exact: true }).click()

    await expect(page).toHaveURL(/\/inventory$/)
  })
})

test.describe('主要ページのスモークテスト', () => {
  const paths = [
    '/inbox',
    '/inventory',
    '/notes',
    '/policies',
    '/teams',
    '/users',
    '/integrations',
    '/settings/services',
    '/settings/api-tokens',
    '/settings/organization',
  ]

  for (const pagePath of paths) {
    test(`${pagePath} がエラーなく表示される`, async ({ page }) => {
      const response = await page.goto(pagePath)

      // サーバーエラー（500 等）や /login への意図しないリダイレクトを検知する
      expect(response?.status()).toBe(200)
      await expect(page).toHaveURL(new URL(pagePath, page.url()).toString())
      await expect(page.getByRole('heading', { name: 'seiton' }).first()).toBeVisible()
    })
  }
})
