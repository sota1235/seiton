import { expect, test } from '@playwright/test'
import { E2E_LOGIN_MEMBER_USER, E2E_MEMBER_USER, MEMBER_STORAGE_STATE_PATH } from './env'
import { createTeam, uniqueName } from './helpers'

test.describe('チーム管理', () => {
  test('チームを作成・編集・削除できる', async ({ page }) => {
    const name = uniqueName('Team')
    const editedName = `${name}-edited`

    // 作成
    await page.goto('/teams')
    await page.getByRole('button', { name: 'チームを作成' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('チームを作成')).toBeVisible()
    await dialog.getByPlaceholder('例: Platform').fill(name)
    await dialog.getByPlaceholder('チームの説明（任意）').fill('E2E テスト用チーム')
    await dialog.getByRole('button', { name: '作成する' }).click()

    // 一覧に表示され、詳細に遷移できる
    await page.getByText(name, { exact: true }).click()
    await expect(page).toHaveURL(/\/teams\/[^/]+$/)
    await expect(page.getByText(name, { exact: true })).toBeVisible()

    // 編集
    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByLabel('チーム名').fill(editedName)
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByText(editedName, { exact: true })).toBeVisible()

    // 削除（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: '削除する' }).click()
    await expect(page).toHaveURL(/\/teams$/)
    await expect(page.getByText(editedName, { exact: true })).toBeHidden()
  })

  test('同じ名前のチームは作れない。理由が出て、入力は残る', async ({ page }) => {
    const name = uniqueName('Team')
    await createTeam(page.request, name)
    const messages: string[] = []
    page.on('dialog', async (alert) => {
      messages.push(alert.message())
      await alert.accept()
    })
    await page.goto('/teams')
    await page.getByRole('button', { name: 'チームを作成' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('例: Platform').fill(name)
    await dialog.getByPlaceholder('チームの説明（任意）').fill('あとから直すつもりの説明')

    await dialog.getByRole('button', { name: '作成する' }).click()

    await expect.poll(() => messages).toEqual(['同じ名前のチームが既に存在します'])
    // 名前だけ直してやり直せるよう、入力は消さない
    await expect(dialog.getByPlaceholder('例: Platform')).toHaveValue(name)
    await expect(dialog.getByPlaceholder('チームの説明（任意）')).toHaveValue('あとから直すつもりの説明')
  })

  test('チームにメンバーを追加し、外せる', async ({ page, request }) => {
    const team = await createTeam(request, uniqueName('Team'))
    await page.goto(`/teams/${team.id}`)

    // 編集中の入力は、メンバーを追加しても消えない
    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByLabel('説明').fill('入力の途中')

    // メンバー追加
    await page.getByRole('button', { name: 'メンバーを追加' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('メンバーを追加')).toBeVisible()
    await dialog.getByRole('combobox').selectOption(E2E_MEMBER_USER.id)
    await dialog.getByRole('button', { name: '追加する' }).click()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeVisible()
    await expect(page.getByLabel('説明')).toHaveValue('入力の途中')

    // メンバーを外す（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: /をチームから外す$/ }).click()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeHidden()
  })

  test('member には、チームを変更する操作を表示しない', async ({ browser, request }) => {
    const teamName = uniqueName('Team')
    const team = await createTeam(request, teamName)
    const added = await request.post(`/api/teams/${team.id}/members`, { data: { userId: E2E_MEMBER_USER.id } })
    expect(added.ok()).toBe(true)

    const context = await browser.newContext({ storageState: MEMBER_STORAGE_STATE_PATH })
    const page = await context.newPage()
    await page.goto('/teams')
    await expect(page.getByRole('link', { name: teamName })).toBeVisible()
    await expect(page.getByRole('button', { name: 'チームを作成' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'GitHub から同期' })).toBeHidden()

    await page.getByRole('link', { name: teamName }).click()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeVisible()
    await expect(page.getByRole('button', { name: '編集する' })).toBeHidden()
    await expect(page.getByRole('button', { name: '削除する' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'メンバーを追加' })).toBeHidden()
    await expect(page.getByRole('button', { name: /をチームから外す$/ })).toBeHidden()
    await context.close()
  })

  test('チームを取得できないときと、存在しないときを区別して表示する', async ({ page, request }) => {
    const teamName = uniqueName('Team')
    const team = await createTeam(request, teamName)
    let failing = true
    await page.route(`**/api/teams/${team.id}`, (route) =>
      failing ? route.fulfill({ status: 500, json: { error: 'error' } }) : route.continue(),
    )
    await page.goto(`/teams/${team.id}`)
    await expect(page.getByText('読み込みに失敗しました。')).toBeVisible()
    failing = false
    await page.getByRole('button', { name: '再読み込み' }).click()
    await expect(page.getByRole('heading', { name: teamName })).toBeVisible()

    await page.goto('/teams/not-found')
    await expect(page.getByText('チームが見つかりませんでした。')).toBeVisible()
  })
})

test.describe('チームの通知チャンネル', () => {
  const CHANNEL = { id: 'C0000000001', name: 'platform-alerts', isPrivate: false, isExternal: false, isMember: true }
  const OPTIONS_API = '**/slack-channel-options*'

  test('admin がチャンネルを検索して追加し、削除できる', async ({ page, request }) => {
    const team = await createTeam(request, uniqueName('Team'))
    const external = { ...CHANNEL, id: 'C0000000002', name: 'partner-alerts', isExternal: true }
    await page.route(OPTIONS_API, (route) =>
      route.fulfill({ json: { channels: [CHANNEL, external], truncated: false } }),
    )
    await page.goto(`/teams/${team.id}`)

    const section = page.getByTestId('team-slack-channels-section')
    await expect(section.getByText('通知チャンネルは設定されていません。')).toBeVisible()
    const combobox = section.getByRole('combobox', { name: '追加するチャンネル' })
    await combobox.fill('alert')
    await expect(section.getByRole('option')).toHaveText(['#platform-alerts'])
    await section.getByRole('option', { name: '#platform-alerts' }).click()
    await section.getByRole('button', { name: '追加' }).click()

    const list = section.getByRole('list', { name: '通知チャンネル' })
    await expect(list.getByText('#platform-alerts')).toBeVisible()
    await page.reload()
    await expect(list.getByText('#platform-alerts')).toBeVisible()

    await list.getByRole('button', { name: '#platform-alerts を削除' }).click()
    await expect(section.getByText('通知チャンネルは設定されていません。')).toBeVisible()
  })

  test('member は、所属するチームの通知チャンネルだけを変更できる', async ({ browser, request }) => {
    const mine = await createTeam(request, uniqueName('Team'))
    const other = await createTeam(request, uniqueName('Team'))
    const added = await request.post(`/api/teams/${mine.id}/members`, { data: { userId: E2E_LOGIN_MEMBER_USER.id } })
    expect(added.ok()).toBe(true)
    for (const team of [mine, other]) {
      const res = await request.post(`/api/teams/${team.id}/slack-channels`, { data: { channelId: CHANNEL.id } })
      expect(res.status()).toBe(201)
    }

    const context = await browser.newContext({ storageState: MEMBER_STORAGE_STATE_PATH })
    const page = await context.newPage()
    await page.route(OPTIONS_API, (route) => route.fulfill({ json: { channels: [CHANNEL], truncated: false } }))
    const section = page.getByTestId('team-slack-channels-section')

    await page.goto(`/teams/${other.id}`)
    await expect(section.getByText(CHANNEL.id)).toBeVisible()
    await expect(section.getByRole('button')).toHaveCount(0)
    const denied = await context.request.delete(`/api/teams/${other.id}/slack-channels/${CHANNEL.id}`)
    expect(denied.status()).toBe(403)

    // 一覧を取得できなくても、更新して復帰できる。更新に失敗したら前回の一覧を残す
    let failing = true
    await page.route(OPTIONS_API, (route) =>
      failing
        ? route.fulfill({ status: 502, json: { error: 'Slack からチャンネルを取得できませんでした。' } })
        : route.fulfill({ json: { channels: [CHANNEL], truncated: false } }),
    )
    await page.goto(`/teams/${mine.id}`)
    const reload = section.getByRole('button', { name: '一覧を更新' })
    const addField = section.getByRole('combobox', { name: '追加するチャンネル' })
    await expect(section.getByText('Slack からチャンネルを取得できませんでした。')).toBeVisible()
    await expect(addField).toBeHidden()
    failing = false
    await reload.click()
    await expect(addField).toBeVisible()
    failing = true
    await reload.click()
    await expect(section.getByText('前回の一覧を表示しています。')).toBeVisible()
    await expect(addField).toBeVisible()

    await section.getByRole('button', { name: '#platform-alerts を削除' }).click()
    await expect(section.getByText('通知チャンネルは設定されていません。')).toBeVisible()
    await context.close()
  })
})

test.describe('GitHub からの同期ダイアログ', () => {
  // GitHub API には接続しないため、チーム取得と同期の API はブラウザ側でモックする
  test('ダイアログの見出しが手順に応じて表示される', async ({ page }) => {
    const teamName = uniqueName('GitHubTeam')
    await page.route('**/api/teams/sync-github', (route) => {
      if (route.request().method() === 'POST') {
        return route.fulfill({
          json: {
            created: 1,
            skipped: 0,
            createdTeams: [{ id: 'gh-team-1', name: teamName }],
            skippedTeams: [],
          },
        })
      }
      return route.fulfill({ json: { teams: [{ name: teamName, description: null }] } })
    })

    await page.goto('/teams')
    await page.getByRole('button', { name: 'GitHub から同期' }).click()

    const dialog = page.getByRole('dialog')
    // 見出しの式が文字列として表示される退行（見出しに期待文言が「含まれる」）を検知するため exact で照合する
    await expect(dialog.getByRole('heading', { name: 'GitHub からチームを同期', exact: true })).toBeVisible()
    await expect(dialog.getByText(teamName)).toBeVisible()

    await dialog.getByRole('button', { name: '1件を同期する' }).click()
    await expect(dialog.getByRole('heading', { name: '同期結果', exact: true })).toBeVisible()
    await expect(dialog.getByText(teamName)).toBeVisible()

    // ヘッダーの × アイコンも aria-label が「閉じる」のため、表示テキストで結果画面のボタンを特定する
    await dialog.getByText('閉じる', { exact: true }).click()
    await expect(dialog).toBeHidden()
  })
})
