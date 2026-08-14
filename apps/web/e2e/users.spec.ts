import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER, STORAGE_STATE_PATH } from './env'
import { uniqueName } from './helpers'

test.use({ storageState: STORAGE_STATE_PATH })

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

    // member → admin
    await memberRow.getByRole('button').click()
    await page.getByRole('button', { name: 'ロールを変更する' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog.getByRole('heading', { name: 'ロールを変更' })).toBeVisible()
    await dialog.locator('select').selectOption('admin')
    await dialog.getByRole('button', { name: '変更する' }).click()
    await expect(memberRow.getByText('管理者')).toBeVisible()

    // admin → member に戻す（他テストへの影響を避けるため）
    await memberRow.getByRole('button').click()
    await page.getByRole('button', { name: 'ロールを変更する' }).click()
    await page.locator('dialog[open] select').selectOption('member')
    await page.locator('dialog[open]').getByRole('button', { name: '変更する' }).click()
    await expect(memberRow.getByText('メンバー')).toBeVisible()
  })

  test('自分自身のロール変更メニューは表示されない', async ({ page }) => {
    await page.goto('/users')
    const selfRow = page.locator('tr').filter({ hasText: E2E_ADMIN_USER.email })
    await expect(selfRow).toBeVisible()

    await expect(selfRow.getByRole('button')).toHaveCount(0)
  })
})
