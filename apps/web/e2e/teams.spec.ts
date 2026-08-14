import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER, STORAGE_STATE_PATH } from './env'
import { createTeam, uniqueName } from './helpers'

test.use({ storageState: STORAGE_STATE_PATH })

test.describe('チーム管理', () => {
  test('チームを作成・編集・削除できる', async ({ page }) => {
    const name = uniqueName('Team')
    const editedName = `${name}-edited`

    // 作成
    await page.goto('/teams')
    await page.getByRole('button', { name: 'チームを作成' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog.getByText('チームを作成')).toBeVisible()
    await dialog.getByPlaceholder('例: Platform').fill(name)
    await dialog.getByPlaceholder('チームの説明（任意）').fill('E2E テスト用チーム')
    await dialog.getByRole('button', { name: '作成する' }).click()

    // 一覧に表示され、詳細に遷移できる
    await page.getByText(name, { exact: true }).click()
    await expect(page).toHaveURL(/\/teams\/[^/]+$/)
    await expect(page.getByText(name, { exact: true })).toBeVisible()

    // 編集（閉じたダイアログ内の非表示 input を除外するため :visible で絞る）
    await page.getByRole('button', { name: '編集' }).click()
    const nameInput = page.locator('input:visible').first()
    await nameInput.fill(editedName)
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByText(editedName, { exact: true })).toBeVisible()

    // 削除（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: '削除', exact: true }).click()
    await expect(page).toHaveURL(/\/teams$/)
    await expect(page.getByText(editedName, { exact: true })).toBeHidden()
  })

  test('チームにメンバーを追加・削除できる', async ({ page, request }) => {
    const team = await createTeam(request, uniqueName('Team'))
    await page.goto(`/teams/${team.id}`)

    // メンバー追加
    await page.getByRole('button', { name: 'メンバーを追加' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog.getByText('メンバーを追加')).toBeVisible()
    await dialog.locator('select').selectOption(E2E_MEMBER_USER.id)
    await dialog.getByRole('button', { name: '追加する' }).click()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeVisible()

    // メンバー削除（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: 'メンバーを削除' }).click()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeHidden()
  })
})
