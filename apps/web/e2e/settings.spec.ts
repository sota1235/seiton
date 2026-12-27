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

  // 通知先は組織で 1 つなので、並列に実行すると互いの設定を上書きする
  test.describe('Slack 通知', () => {
    test.describe.configure({ mode: 'default' })

    const CHANNELS_API = '**/api/settings/slack-notification/channels'

    test('一覧からチャンネルを選んで設定し、止められる', async ({ page }) => {
      // 前回の試行が残した値と同じだと保存できないため、毎回違う ID を使う
      const channelId = `C${Date.now()}`
      const channels = [{ id: 'C0000000001', name: 'general', isPrivate: false }]
      await page.route(CHANNELS_API, (route) => route.fulfill({ json: { channels } }))
      await page.goto('/settings/services')

      const section = page.getByTestId('slack-notification-section')
      const select = section.getByLabel('チャンネル')
      const save = section.getByRole('button', { name: '保存' })
      await expect(select).toBeVisible()

      // Slack で App を招待したあと、一覧を更新すると選べるようになる
      channels.push({ id: channelId, name: 'security', isPrivate: true })
      await section.getByRole('button', { name: '一覧を更新' }).click()
      await select.selectOption({ label: '#security（非公開）' })
      await save.click()
      await expect(section.getByRole('status')).toHaveText('保存しました')
      await page.reload()
      await expect(select).toHaveValue(channelId)

      await select.selectOption({ label: '通知しない' })
      await save.click()
      await expect(section.getByRole('status')).toHaveText('保存しました')
      await page.reload()
      await expect(select).toHaveValue('')
    })

    test('一覧を取得できなければ、理由を表示してチャンネル ID を入力できる', async ({ page }) => {
      await page.route(CHANNELS_API, (route) =>
        route.fulfill({ status: 502, json: { error: 'Slack からチャンネルを取得できませんでした。' } }),
      )
      await page.goto('/settings/services')

      const section = page.getByTestId('slack-notification-section')
      const input = section.getByLabel('チャンネル ID')
      const save = section.getByRole('button', { name: '保存' })
      await expect(section.getByText('Slack からチャンネルを取得できませんでした。')).toBeVisible()

      await input.fill('#general')
      await save.click()
      await expect(section.getByText('チャンネル ID は C か G で始まる')).toBeVisible()

      const channelId = `C${Date.now()}`
      await input.fill(channelId)
      await save.click()
      await expect(section.getByRole('status')).toHaveText('保存しました')
      await page.reload()
      await expect(input).toHaveValue(channelId)
    })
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
