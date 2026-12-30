import { expect, test } from '@playwright/test'
import { E2E_ORG, MEMBER_STORAGE_STATE_PATH } from './env'
import { createCredential, createServiceFixture, uniqueName } from './helpers'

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

  test('有効にする権限がなければ、有効なサービスだけを表示する', async ({ browser }) => {
    const member = await browser.newContext({ storageState: MEMBER_STORAGE_STATE_PATH })
    const page = await member.newPage()
    await page.goto('/settings/services')

    await expect(page.getByRole('region', { name: '有効なサービス' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'プリセットから追加' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'カスタムサービスを追加' })).toBeHidden()
    await member.close()
  })

  test('カスタムサービスを作成し、タイプを追加してから削除できる', async ({ page }) => {
    const serviceName = uniqueName('Svc')
    await page.goto('/settings/services')

    // カスタムサービスを作成
    await page.getByRole('button', { name: 'カスタムサービスを追加' }).click()
    const addDialog = page.getByRole('dialog')
    await expect(addDialog.getByText('カスタムサービスを追加')).toBeVisible()
    await addDialog.getByPlaceholder('例: Stripe').fill(serviceName)
    await addDialog.getByRole('button', { name: '追加する' }).click()

    const serviceRow = page
      .getByRole('region', { name: '有効なサービス' })
      .getByTestId('service-row')
      .filter({ hasText: serviceName })
    await expect(serviceRow.getByText('カスタム', { exact: true })).toBeVisible()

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

  test('プリセットを有効化し、追加したタイプを削除してから無効化できる', async ({ page, request }) => {
    // ほかのテストが使わないプリセット。前回の試行が途中で終わっていれば、無効に戻してから始める
    const presetName = 'Box'
    const { services } = await (await request.get('/api/settings/services')).json() as {
      services: { id: string; name: string; isPreset: boolean }[]
    }
    const active = services.find((s) => s.isPreset && s.name === presetName)
    if (active) {
      const res = await request.post('/api/settings/services/deactivate-preset', { data: { serviceId: active.id } })
      expect(res.ok(), await res.text()).toBe(true)
    }
    const typeName = uniqueName('Token')

    await page.goto('/settings/services')
    const rowIn = (section: string) =>
      page
        .getByRole('region', { name: section })
        .getByTestId('service-row')
        .filter({ has: page.getByText(presetName, { exact: true }) })
    const activeRow = rowIn('有効なサービス')
    const addableRow = rowIn('プリセットから追加')
    await expect(addableRow).toBeVisible()
    await expect(activeRow).toBeHidden()

    // 押した行はその場に残って結果を示し、有効なサービスにも加わる
    await addableRow.getByRole('button', { name: '有効化する' }).click()
    await expect(addableRow.getByRole('status')).toHaveText('有効にしました')
    await expect(activeRow).toBeVisible()
    // 開き直すと、有効なサービスだけに出る
    await page.reload()
    await expect(activeRow).toBeVisible()
    await expect(addableRow).toBeHidden()

    await activeRow.getByRole('button', { name: 'タイプを管理する' }).click()

    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('キータイプ名').fill(typeName)
    await dialog.getByLabel('キータイプ名').press('Enter')
    // プリセットのタイプには削除を出さず、追加したタイプだけを消せる
    await dialog.getByRole('button', { name: `${typeName} を削除する` }).click()
    await expect(dialog.getByText(typeName, { exact: true })).toBeHidden()
    await expect(dialog.getByText('プリセット', { exact: true }).first()).toBeVisible()
    await expect(dialog.getByRole('button', { name: /を削除する$/ })).toBeHidden()

    await dialog.getByRole('button', { name: 'サービスを無効化する' }).click()
    await expect(dialog).toBeHidden()
    await expect(addableRow.getByRole('button', { name: '有効化する' })).toBeVisible()
    await expect(activeRow).toBeHidden()
  })

  test('使用中のタイプとサービスは削除できず、理由を表示する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    await createCredential(request, fixture)

    await page.goto('/settings/services')
    await page
      .getByTestId('service-row')
      .filter({ hasText: fixture.serviceName })
      .getByRole('button', { name: 'タイプを管理する' })
      .click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: `${fixture.keyTypeName} を削除する` }).click()
    await expect(dialog.getByRole('alert')).toContainText('使用')
    await expect(dialog.getByText(fixture.keyTypeName, { exact: true })).toBeVisible()

    await dialog.getByRole('button', { name: 'サービスを削除する' }).click()
    await expect(dialog.getByRole('alert')).toContainText('使用')
    await expect(dialog).toBeVisible()
  })
})
