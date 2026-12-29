import { generateKeyPairSync } from 'node:crypto'
import { expect, test } from '@playwright/test'
import {
  clearIssueIntegration,
  createCredential,
  createServiceFixture,
  seedCredentialIssuerState,
  seedIssueIntegration,
  seedIssueLink,
  seedIssueSyncError,
  seedStoredCredential,
  setIssueRepository,
  showOnlyTasks,
  uniqueName,
} from './helpers'

const REPOSITORY = 'my-org/security-tasks'

/**
 * Task からの Issue の作成（spec-issue-tracker.md）。
 * GitHub は呼ばず、Issue を作る API と接続の API だけを page.route で置き換える。
 * 接続は 1 組織に 1 つのため、このファイルのテストは順に実行する
 */
test.describe('GitHub Issues', () => {
  test.describe.configure({ mode: 'serial' })

  test('接続できない理由をダイアログに出し、入力を残す', async ({ page }) => {
    await clearIssueIntegration()
    const reason = 'my-org/security-tasks は非公開（private）ではないため、Issue を作れません'
    let sent: Record<string, unknown> = {}
    await page.route('**/api/integrations', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      sent = route.request().postDataJSON() as Record<string, unknown>
      await route.fulfill({ status: 400, json: { error: reason } })
    })

    await page.goto('/integrations')
    // スキャンする接続とは、タブを分けて並べる
    await expect(page.getByTestId('available-integration').filter({ hasText: 'GitHub Issues' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Issue 連携' }).click()
    await expect(page).toHaveURL(/\/integrations\/issues$/)
    await page
      .getByTestId('available-integration')
      .filter({ hasText: 'GitHub Issues' })
      .getByRole('button', { name: '接続する' })
      .click()

    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('リポジトリ').fill(REPOSITORY)
    await dialog.getByLabel('App ID').fill('123456')
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    await dialog
      .getByPlaceholder('-----BEGIN RSA PRIVATE KEY-----')
      .fill(privateKey.export({ type: 'pkcs1', format: 'pem' }) as string)
    await dialog.getByLabel('Installation ID').fill('78901234')
    await dialog.getByRole('button', { name: '接続する' }).click()

    await expect(dialog.getByText(reason)).toBeVisible()
    await expect(dialog.getByLabel('リポジトリ')).toHaveValue(REPOSITORY)
    expect(sent).toMatchObject({
      type: 'github_issues',
      config: { issueRepository: REPOSITORY },
      credential: { type: 'github_issues', appId: '123456', installationId: 78901234 },
    })
  })

  test('Task から Issue を作成し、紐付けを解除できる', async ({ page, request }) => {
    const { integrationId } = await seedIssueIntegration(uniqueName('GitHub-Issues'), REPOSITORY)
    const fixture = await createServiceFixture(request)
    const name = uniqueName('cred')
    const credential = await createCredential(request, fixture, { name })
    // 同じ Credential に 2 種類のタスクが出る状態にする
    await seedCredentialIssuerState(credential.id, { issuerExpiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000) })
    const plan = await request.post(`/api/inventory/credentials/${credential.id}/planned-action`, {
      data: { plannedAction: 'revoke' },
    })
    expect(plan.ok()).toBe(true)

    await showOnlyTasks(page, name)
    await page.goto('/inbox')
    const rows = page.getByRole('listitem').filter({ hasText: name })
    const createButtons = rows.getByRole('button', { name: 'Issue を作成' })
    const issueLinks = rows.getByRole('link', { name: 'Issue #12' })
    // Note 未紐付けの行もあるが、台帳の整理なので Issue は作れない
    await expect(rows).toHaveCount(3)
    await expect(createButtons).toHaveCount(2)

    // 失敗した理由は、押した行に出る
    await page.route('**/api/issue-links', (route) =>
      route.fulfill({ status: 502, json: { error: 'GitHub に接続できませんでした' } }),
    )
    await createButtons.first().click()
    await expect(rows.getByRole('alert')).toHaveText('GitHub に接続できませんでした')

    await page.unroute('**/api/issue-links')
    await page.route('**/api/issue-links', async (route) => {
      expect(route.request().postDataJSON()).toEqual({ subjectType: 'credential', subjectId: credential.id })
      const issueLink = await seedIssueLink({
        integrationId,
        credentialId: credential.id,
        repository: REPOSITORY,
        number: '12',
      })
      await route.fulfill({ status: 201, json: { issueLink } })
    })
    // 失敗した行とは別の行から作成する
    await createButtons.last().click()

    // 前の失敗は消え、同じ Credential の行は、どれも同じ Issue になる
    await expect(issueLinks).toHaveCount(2)
    await expect(issueLinks.first()).toHaveAttribute('href', `https://github.com/${REPOSITORY}/issues/12`)
    await expect(createButtons).toHaveCount(0)
    await expect(rows.getByRole('alert')).toHaveCount(0)
    await page.goto('/inbox')
    await expect(issueLinks).toHaveCount(2)

    await rows.getByRole('button', { name: 'Issue の紐付けを解除' }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('GitHub の Issue は閉じずに残ります')
    await dialog.getByRole('button', { name: '解除する' }).click()
    await expect(createButtons).toHaveCount(2)
    await page.goto('/inbox')
    await expect(createButtons).toHaveCount(2)
  })

  test('同期した Issue の状態と、同期できない理由を表示する', async ({ page, request }) => {
    const { integrationId } = await seedIssueIntegration(uniqueName('GitHub-Issues'), REPOSITORY)
    const fixture = await createServiceFixture(request)
    const seedTask = async (number: string, issue: { status: 'open' | 'closed' | 'unavailable'; assignee?: string }) => {
      const name = uniqueName('cred')
      const credential = await createCredential(request, fixture, { name })
      const plan = await request.post(`/api/inventory/credentials/${credential.id}/planned-action`, {
        data: { plannedAction: 'revoke' },
      })
      expect(plan.ok()).toBe(true)
      await seedIssueLink({ integrationId, credentialId: credential.id, repository: REPOSITORY, number, ...issue })
      return page.getByRole('listitem').filter({ hasText: name })
    }
    const open = await seedTask('51', { status: 'open', assignee: 'alice' })
    const closed = await seedTask('52', { status: 'closed' })
    const unavailable = await seedTask('53', { status: 'unavailable' })

    await page.goto('/inbox?tab=revoke_pending')
    await expect(open).toContainText('Issue の担当者: alice')
    await expect(open).not.toContainText('まだ解消を確認できていません')
    // Issue が閉じられても、対応が必要な状態が残っていればタスクは消えない
    await expect(closed).toContainText('まだ解消を確認できていません')
    await expect(closed.getByRole('link', { name: 'Issue #52' })).toBeVisible()
    await expect(unavailable).toContainText('Issue を確認できません')

    await seedIssueSyncError(integrationId, 'GitHub App の認証に失敗しました')
    await page.goto(`/integrations/${integrationId}`)
    await expect(page.getByText('Issue を同期できていません: GitHub App の認証に失敗しました')).toBeVisible()
  })

  test('詳細にスキャンの操作を出さず、切断すると紐付けも終わる', async ({ page, request }) => {
    const displayName = uniqueName('GitHub-Issues')
    const { integrationId } = await seedIssueIntegration(displayName, REPOSITORY)
    const fixture = await createServiceFixture(request)
    const name = uniqueName('cred')
    const credential = await createCredential(request, fixture, { name })
    const plan = await request.post(`/api/inventory/credentials/${credential.id}/planned-action`, {
      data: { plannedAction: 'revoke' },
    })
    expect(plan.ok()).toBe(true)
    await seedIssueLink({ integrationId, credentialId: credential.id, repository: REPOSITORY, number: '34' })

    await page.goto('/inbox?tab=revoke_pending')
    const row = page.getByRole('listitem').filter({ hasText: name })
    await expect(row.getByRole('link', { name: 'Issue #34' })).toBeVisible()

    await page.goto('/integrations')
    const integrationRow = page.getByTestId('integration-row').filter({ hasText: displayName })
    await expect(page.getByTestId('available-integration').filter({ hasText: 'Actions Secrets' })).toBeVisible()
    await expect(integrationRow).toHaveCount(0)

    await page.getByRole('link', { name: 'Issue 連携' }).click()
    await expect(integrationRow).toBeVisible()
    // 接続は 1 つだけなので、接続済みなら候補に出さない
    await expect(page.getByTestId('available-integration')).toHaveCount(0)

    await integrationRow.getByRole('link', { name: displayName }).click()
    await page.getByRole('link', { name: 'Integrations に戻る' }).click()
    await expect(page).toHaveURL(/\/integrations\/issues$/)

    // スキャン履歴の URL を直接開いても、概要に戻る
    await page.goto(`/integrations/${integrationId}/scan-logs`)
    await expect(page).toHaveURL(new RegExp(`/integrations/${integrationId}$`))
    await expect(page.getByRole('heading', { name: displayName })).toBeVisible()
    await expect(page.getByRole('link', { name: REPOSITORY })).toBeVisible()
    await expect(page.getByRole('button', { name: /スキャン/ })).toBeHidden()
    await expect(page.getByText('最終スキャン')).toBeHidden()

    await page
      .getByTestId('integration-disconnect-section')
      .getByRole('button', { name: '切断する' })
      .click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('作成した Issue は GitHub に残ります')
    await expect(dialog.getByRole('checkbox')).toBeHidden()
    await dialog.getByRole('button', { name: '切断する' }).click()
    await expect(page).toHaveURL(/\/integrations\/issues$/)

    // 未接続になり、リンクも作成ボタンも出ない
    await page.goto('/inbox?tab=revoke_pending')
    await expect(row).toBeVisible()
    await expect(row.getByRole('link', { name: 'Issue #34' })).toBeHidden()
    await expect(row.getByRole('button', { name: 'Issue を作成' })).toBeHidden()
  })

  test('Issue の作成先のリポジトリを変更でき、使えないリポジトリなら理由を出して入力を残す', async ({ page }) => {
    const { integrationId } = await seedIssueIntegration(uniqueName('GitHub-Issues'), REPOSITORY)
    await seedStoredCredential(integrationId, 'github_issues')

    const publicRepository = 'my-org/public-site'
    const nextRepository = 'my-org/new-security-tasks'
    const reason = `${publicRepository} は非公開（private）ではないため、Issue を作れません`
    await page.route(`**/api/integrations/${integrationId}`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback()
      const body = route.request().postDataJSON() as { config: { issueRepository: string } }
      if (body.config.issueRepository === publicRepository) {
        return route.fulfill({ status: 400, json: { error: reason } })
      }
      await setIssueRepository(integrationId, body.config.issueRepository)
      await route.fulfill({ json: {} })
    })

    await page.goto(`/integrations/${integrationId}`)
    const row = page.getByTestId('integration-setting-row').filter({ hasText: REPOSITORY })
    await row.getByRole('button', { name: '変更する' }).click()
    const dialog = page.getByRole('dialog')
    const input = dialog.getByLabel('リポジトリ')
    await expect(input).toHaveValue(REPOSITORY)

    await input.fill(publicRepository)
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(dialog.getByText(reason)).toBeVisible()
    await expect(input).toHaveValue(publicRepository)

    await input.fill(nextRepository)
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('link', { name: nextRepository })).toBeVisible()
  })
})
