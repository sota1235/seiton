import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER } from './env'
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
    await page.getByRole('button', { name: '編集' }).click()
    await page.getByLabel('チーム名').fill(editedName)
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
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('メンバーを追加')).toBeVisible()
    await dialog.getByRole('combobox').selectOption(E2E_MEMBER_USER.id)
    await dialog.getByRole('button', { name: '追加する' }).click()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeVisible()

    // メンバー削除（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: 'メンバーを削除' }).click()
    await expect(page.getByText(E2E_MEMBER_USER.email)).toBeHidden()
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

  test('チームを取得できないときは理由と設定手順への導線が表示され、再試行できる', async ({ page }) => {
    const teamName = uniqueName('GitHubTeam')
    // GitHub インテグレーションを接続していない組織に API が返すエラー（apps/web/src/lib/github-teams.ts）
    const notConnected =
      'GitHub インテグレーションが接続されていません。Integrations 画面で GitHub を接続すると、その Organization のチームを同期できます。'
    let connected = false
    await page.route('**/api/teams/sync-github', (route) =>
      connected
        ? route.fulfill({ json: { teams: [{ name: teamName, description: null }] } })
        : route.fulfill({ status: 400, json: { error: notConnected } }),
    )

    await page.goto('/teams')
    await page.getByRole('button', { name: 'GitHub から同期' }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(notConnected)).toBeVisible()
    // 取得できていないのに「同期する」ボタンを出さない
    await expect(dialog.getByRole('button', { name: /件を同期する/ })).toHaveCount(0)

    const docsLink = dialog.getByRole('link', { name: 'チームの同期に必要な設定を見る' })
    await expect(docsLink).toHaveAttribute('href', '/docs/integrations/github')
    const popupPromise = page.waitForEvent('popup')
    await docsLink.click()
    const docsPage = await popupPromise
    await expect(docsPage.getByRole('heading', { name: 'GitHub のチームを取り込む' })).toBeVisible()

    // 接続を済ませてから再試行すると、ダイアログを開き直さなくてもチームが表示される
    connected = true
    await dialog.getByRole('button', { name: '再試行' }).click()
    await expect(dialog.getByText(teamName)).toBeVisible()
    await expect(dialog.getByText(notConnected)).toBeHidden()
  })
})
