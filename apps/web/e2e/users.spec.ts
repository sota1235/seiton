import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER } from './env'

test.describe('ユーザー管理', () => {
  test('ユーザー一覧に組織のユーザーが表示される', async ({ page }) => {
    await page.goto('/users')

    await expect(page.getByText(E2E_ADMIN_USER.email)).toBeVisible()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeVisible()
  })

  test('他のユーザーのロールを変更できる', async ({ page }) => {
    await page.goto('/users')
    const memberRow = page.locator('tr').filter({ hasText: E2E_MEMBER_USER.email })
    await expect(memberRow).toBeVisible()

    async function changeRole(role: 'admin' | 'member', expectedBadge: string) {
      await memberRow.getByRole('button').click()
      await page.getByRole('button', { name: 'ロールを変更する' }).click()
      const dialog = page.locator('dialog[open]')
      await expect(dialog.getByRole('heading', { name: 'ロールを変更' })).toBeVisible()
      await dialog.locator('select').selectOption(role)
      await dialog.getByRole('button', { name: '変更する' }).click()
      await expect(memberRow.getByText(expectedBadge)).toBeVisible()
    }

    // 前回の試行が member → admin 昇格と復元の間で失敗していても自己回復できるよう、
    // 現在のロールを読み取ってから反対のロールへトグルする
    // （同一ロールを選ぶと「変更する」が disabled のままになるため）
    const isMemberNow = await memberRow.getByText('メンバー').isVisible()
    if (!isMemberNow) {
      await changeRole('member', 'メンバー')
    }

    // member → admin
    await changeRole('admin', '管理者')
    // admin → member に戻す（他テストへの影響を避けるため）
    await changeRole('member', 'メンバー')
  })

  test('自分自身のロール変更メニューは表示されない', async ({ page }) => {
    await page.goto('/users')
    const selfRow = page.locator('tr').filter({ hasText: E2E_ADMIN_USER.email })
    await expect(selfRow).toBeVisible()

    await expect(selfRow.getByRole('button')).toHaveCount(0)
  })
})
