import { expect, test } from '@playwright/test'
import { E2E_ORG } from './env'
import { uniqueName } from './helpers'

test.describe('サービス設定', () => {
  test('組織情報が表示される', async ({ page }) => {
    await page.goto('/settings/services')

    await expect(page.getByText('組織情報')).toBeVisible()
    await expect(page.getByText(E2E_ORG.name)).toBeVisible()
    await expect(page.getByText(E2E_ORG.id)).toBeVisible()
  })

  test('デプロイ情報が表示される', async ({ page }) => {
    await page.goto('/settings/services')

    const section = page.getByTestId('deployment-info-section')
    await expect(section.getByText('デプロイ情報')).toBeVisible()
    // E2E は next dev（ビルド情報なし）で動くため、ローカル開発の表示になる。
    // デプロイ済みイメージではコミット・ブランチが表示される
    await expect(section.getByText('ローカル開発環境で動作しています', { exact: false })).toBeVisible()
  })

  test('Slack 通知のチャンネルを設定し、空にして止められる', async ({ page }) => {
    await page.goto('/settings/services')

    const section = page.getByTestId('slack-notification-section')
    const input = section.getByLabel('チャンネル ID')
    const save = section.getByRole('button', { name: '保存' })

    await input.fill('#general')
    await save.click()
    await expect(section.getByText('チャンネル ID は C か G で始まる')).toBeVisible()

    // 前回の試行が残した値と同じだと保存できないため、毎回違う ID を使う
    const channelId = `C${Date.now()}`
    await input.fill(channelId)
    await save.click()
    await expect(section.getByRole('status')).toHaveText('保存しました')
    await page.reload()
    await expect(input).toHaveValue(channelId)

    await input.fill('')
    await save.click()
    await expect(section.getByRole('status')).toHaveText('保存しました')
    await page.reload()
    await expect(input).toHaveValue('')
  })

  test('プリセットサービスの一覧が表示される', async ({ page }) => {
    await page.goto('/settings/services')

    await expect(page.getByText('プリセットサービス')).toBeVisible()
    await expect(page.getByText('GitHub', { exact: true })).toBeVisible()
  })

  test('カスタムサービスを作成し、タイプを追加してから削除できる', async ({ page }) => {
    const serviceName = uniqueName('Svc')
    await page.goto('/settings/services')

    // カスタムサービスを作成
    await page.getByRole('button', { name: 'サービスを追加' }).click()
    const addDialog = page.getByRole('dialog')
    await expect(addDialog.getByText('カスタムサービスを追加')).toBeVisible()
    await addDialog.getByPlaceholder('例: Stripe').fill(serviceName)
    await addDialog.getByRole('button', { name: '作成', exact: true }).click()

    const serviceRow = page.getByTestId('service-row').filter({ hasText: serviceName })
    await expect(serviceRow).toBeVisible()

    // 管理ダイアログでキータイプ・ロケーションタイプを追加
    await serviceRow.getByRole('button', { name: '管理' }).click()
    const detailDialog = page.getByRole('dialog')
    await expect(detailDialog.getByText(serviceName)).toBeVisible()

    await detailDialog.getByPlaceholder('キータイプ名を入力...').fill('API Key')
    await detailDialog.getByPlaceholder('キータイプ名を入力...').press('Enter')
    await expect(detailDialog.getByText('API Key')).toBeVisible()

    await detailDialog.getByPlaceholder('ロケーションタイプ名を入力...').fill('Repository')
    await detailDialog.getByPlaceholder('ロケーションタイプ名を入力...').press('Enter')
    await expect(detailDialog.getByText('Repository')).toBeVisible()

    // 未使用のサービスは削除できる
    await detailDialog.getByRole('button', { name: 'サービスを削除' }).click()
    await expect(serviceRow).toBeHidden()
  })
})
