import { expect, test } from '@playwright/test'
import { E2E_ORG, MEMBER_STORAGE_STATE_PATH } from './env'
import { uniqueName } from './helpers'

test.describe('サービス設定', () => {
  test('タブで設定を切り替えても、サイドバーの Settings が選択中のままになる', async ({ page }) => {
    await page.goto('/settings')
    await expect(page).toHaveURL(/\/settings\/services$/)

    const tabs = page.getByRole('navigation', { name: '設定' })
    await tabs.getByRole('link', { name: 'API トークン' }).click()
    await expect(page).toHaveURL(/\/settings\/api-tokens$/)
    await expect(page.getByRole('heading', { name: 'API トークン' })).toBeVisible()

    await tabs.getByRole('link', { name: '組織' }).click()
    await expect(page).toHaveURL(/\/settings\/organization$/)
    await expect(page.getByRole('heading', { name: 'Slack 通知' })).toBeVisible()
    await expect(tabs.getByRole('link', { name: '組織' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
  })

  test('組織情報が表示される', async ({ page }) => {
    await page.goto('/settings/organization')

    await expect(page.getByText('組織情報')).toBeVisible()
    await expect(page.getByText(E2E_ORG.name)).toBeVisible()
    await expect(page.getByText(E2E_ORG.id)).toBeVisible()
  })

  test('デプロイ情報が表示される', async ({ page }) => {
    await page.goto('/settings/organization')

    const section = page.getByTestId('deployment-info-section')
    await expect(section.getByText('デプロイ情報')).toBeVisible()
    // E2E は next dev（ビルド情報なし）で動くため、ローカル開発の表示になる。
    // デプロイ済みイメージではコミット・ブランチが表示される
    await expect(section.getByText('ローカル開発環境で動作しています', { exact: false })).toBeVisible()
  })

  test('サービスを取得できないときは、空の一覧ではなくやり直しを出す', async ({ page }) => {
    const API = '**/api/settings/services'
    await page.route(API, (route) => route.fulfill({ status: 500, json: { error: 'error' } }))
    await page.goto('/settings/services')
    await expect(page.getByText('サービスの取得に失敗しました。')).toBeVisible()

    await page.unroute(API)
    await page.getByRole('button', { name: '再読み込み' }).click()
    await expect(page.getByTestId('service-row').first()).toBeVisible()
  })

  test('参加のしかたを切り替えられる。ドメインの誤りは理由を出して保存しない', async ({ page }) => {
    await page.goto('/settings/organization')

    const section = page.getByTestId('joining-section')
    const input = section.getByLabel('許可するドメイン')
    const inviteOnly = section.getByRole('radio', { name: '招待のみ' })
    const allowDomains = section.getByRole('radio', { name: '指定ドメインを許可' })
    const save = section.getByRole('button', { name: '保存する' })

    await allowDomains.check()
    await input.fill('gmail.com')
    await save.click()
    await expect(section.getByRole('alert')).toHaveText('gmail.com は誰でもアドレスを作れるため、許可できません')

    const domain = `${uniqueName('d').toLowerCase()}.example.com`
    await input.fill(`@${domain.toUpperCase()}\n`)
    await save.click()
    await expect(section.getByRole('status')).toHaveText('保存しました')
    await page.reload()
    await expect(allowDomains).toBeChecked()
    await expect(input).toHaveValue(domain)

    await inviteOnly.check()
    await expect(input).toBeHidden()
    await save.click()
    await expect(section.getByRole('status')).toHaveText('保存しました')
    await page.reload()
    await expect(inviteOnly).toBeChecked()
  })

  test('管理者への DM を有効にして、止められる', async ({ page, browser }) => {
    const section = page.getByTestId('deadline-dm-section')
    // 前回の試行が途中で終わっていても同じところから始める
    await page.request.put('/api/settings/deadline-dm', { data: { enabled: false } })
    await page.goto('/settings/organization')
    await expect(section.getByRole('status')).toHaveText('DM は送っていません')

    await section.getByRole('button', { name: 'DM を有効にする' }).click()
    await expect(section.getByRole('status')).toHaveText('DM を送る設定です')
    await page.reload()
    await expect(section.getByRole('status')).toHaveText('DM を送る設定です')

    // admin 以外には、状態だけを見せる
    const member = await browser.newContext({ storageState: MEMBER_STORAGE_STATE_PATH })
    const memberPage = await member.newPage()
    await memberPage.goto('/settings/organization')
    const memberSection = memberPage.getByTestId('deadline-dm-section')
    await expect(memberSection.getByRole('status')).toHaveText('DM を送る設定です')
    await expect(memberSection.getByRole('button')).toHaveCount(0)
    await member.close()

    await section.getByRole('button', { name: 'DM を止める' }).click()
    await expect(section.getByRole('status')).toHaveText('DM は送っていません')
  })

  // 通知先は組織で 1 つなので、並列に実行すると互いの設定を上書きする
  test.describe('Slack 通知', () => {
    test.describe.configure({ mode: 'default' })

    const CHANNELS_API = '**/api/settings/slack-notification/channels*'

    test('チャンネルを検索して設定し、止められる', async ({ page }) => {
      // 前回の試行が残した値と同じだと保存できないため、毎回違う ID を使う
      const channelId = `C${Date.now()}`
      const channels = [{ id: 'C0000000001', name: 'general', isPrivate: false, isExternal: false, isMember: true }]
      await page.route(CHANNELS_API, (route) => route.fulfill({ json: { channels, truncated: false } }))
      await page.goto('/settings/organization')

      const section = page.getByTestId('slack-notification-section')
      const combobox = section.getByRole('combobox', { name: 'チャンネル' })
      const save = section.getByRole('button', { name: '保存する' })
      await expect(combobox).toBeVisible()

      channels.push({ id: channelId, name: 'security-alerts', isPrivate: false, isExternal: false, isMember: false })
      await section.getByRole('button', { name: '一覧を更新' }).click()
      await combobox.click()
      await expect(section.getByRole('option', { name: '#security-alerts' })).toBeVisible()
      await combobox.fill('ALERT')
      await expect(section.getByRole('option')).toHaveText(['#security-alerts'])
      await combobox.press('Enter')
      await expect(combobox).toHaveValue('#security-alerts')
      await expect(section.getByText('保存すると、Slack App がこのチャンネルに参加します。')).toBeVisible()
      await save.click()
      await expect(section.getByRole('status')).toHaveText('保存しました')
      await page.reload()
      await expect(combobox).toHaveValue('#security-alerts')

      await combobox.click()
      await section.getByRole('option', { name: '通知しない' }).click()
      await save.click()
      await expect(section.getByRole('status')).toHaveText('保存しました')
      await page.reload()
      await expect(combobox).toHaveValue('通知しない')
    })

    test('一覧を取得できなければ、理由を表示してチャンネル ID を入力できる', async ({ page }) => {
      await page.route(CHANNELS_API, (route) =>
        route.fulfill({ status: 502, json: { error: 'Slack からチャンネルを取得できませんでした。' } }),
      )
      await page.goto('/settings/organization')

      const section = page.getByTestId('slack-notification-section')
      const input = section.getByLabel('チャンネル ID')
      const save = section.getByRole('button', { name: '保存する' })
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
    await addDialog.getByRole('button', { name: '追加する' }).click()

    const serviceRow = page.getByTestId('service-row').filter({ hasText: serviceName })
    await expect(serviceRow).toBeVisible()

    // 管理ダイアログでキータイプ・ロケーションタイプを追加
    await serviceRow.getByRole('button', { name: 'タイプを管理する' }).click()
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
