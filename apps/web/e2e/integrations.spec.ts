import { expect, test } from '@playwright/test'
import { uniqueName } from './helpers'

test.describe('インテグレーション', () => {
  test('GitHub インテグレーションを接続・切断できる', async ({ page }) => {
    const displayName = uniqueName('GitHub-E2E')

    await page.goto('/integrations')

    // 利用可能なインテグレーションから GitHub を接続
    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'Actions Secrets / Organization Secrets をスキャン' })
      .getByRole('button', { name: '接続する' })
      .click()

    // インテグレーション作成時は外部 API を呼ばないため、形式さえ正しければダミー値で作成できる
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('GitHub を接続')).toBeVisible()
    await dialog.getByPlaceholder('GitHub', { exact: true }).fill(displayName)
    await dialog.getByPlaceholder('123456', { exact: true }).fill('12345')
    await dialog
      .getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----')
      .fill('-----BEGIN RSA PRIVATE KEY-----\ndummy-key-for-e2e\n-----END RSA PRIVATE KEY-----')
    await dialog.getByPlaceholder('12345678', { exact: true }).fill('678')
    await dialog.getByRole('button', { name: '作成する' }).click()

    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card.getByText('認証情報設定済み')).toBeVisible()

    // 切断
    await card.getByRole('button', { name: '切断', exact: true }).click()
    const deleteDialog = page.getByRole('dialog')
    await expect(deleteDialog.getByText('インテグレーションの切断')).toBeVisible()
    await deleteDialog.getByRole('button', { name: '切断する' }).click()

    await expect(card).toBeHidden()
  })
})
