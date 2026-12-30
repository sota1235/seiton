import { generateKeyPairSync } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { E2E_LOGIN_MEMBER_USER, MEMBER_STORAGE_STATE_PATH } from './env'
import {
  clearIssueIntegration,
  createCredential,
  createServiceFixture,
  createTeam,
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

  test('選んだタスクの Issue をまとめて作成し、作成できたものだけ選択から外す', async ({ page, request }) => {
    const { integrationId } = await seedIssueIntegration(uniqueName('GitHub-Issues'), REPOSITORY)
    const fixture = await createServiceFixture(request)
    const prefix = uniqueName('bulk')
    // Issue を作れない Note 未紐付けの行だけが出る
    const noteOnlyName = `${prefix}-note-only`
    await createCredential(request, fixture, { name: noteOnlyName })
    const seedTask = async (suffix: string) => {
      const name = `${prefix}-${suffix}`
      const credential = await createCredential(request, fixture, { name })
      const plan = await request.post(`/api/inventory/credentials/${credential.id}/planned-action`, {
        data: { plannedAction: 'revoke' },
      })
      expect(plan.ok()).toBe(true)
      return { id: credential.id, rows: page.getByRole('listitem').filter({ hasText: name }), name }
    }
    const first = await seedTask('first')
    const second = await seedTask('second')
    const third = await seedTask('third')
    // first だけ、同じ Credential に 2 種類のタスクが出る
    await seedCredentialIssuerState(first.id, { issuerExpiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000) })

    await showOnlyTasks(page, prefix)
    await page.goto('/inbox')
    const toolbar = page.getByRole('group', { name: 'まとめて操作' })
    const selectAll = toolbar.getByRole('checkbox', { name: 'このページをすべて選択' })
    const checkboxOf = (task: typeof first) => page.getByRole('checkbox', { name: `${task.name} を選択` })

    // 同じ Credential の行は一緒に選ばれ、1 件と数える
    await expect(first.rows).toHaveCount(3)
    await expect(checkboxOf(first)).toHaveCount(3)
    await checkboxOf(first).first().check()
    await expect(checkboxOf(first).last()).toBeChecked()
    await expect(toolbar).toContainText('1 件を選択中')
    await checkboxOf(first).first().uncheck()

    // Issue を作れない行も選べる。ボタンには、選んだうち作成できる件数を出す
    const noteOnly = page.getByRole('checkbox', { name: `${noteOnlyName} を選択` })
    await noteOnly.check()
    await expect(toolbar).toContainText('選んだ行にできる操作はありません')
    await selectAll.click()
    await expect(toolbar).toContainText('4 件を選択中')

    const requested: string[] = []
    const reason = '対応が必要なタスクはもうありません。画面を読み込み直してください'
    await page.route('**/api/issue-links', async (route) => {
      const { subjectId } = route.request().postDataJSON() as { subjectId: string }
      requested.push(subjectId)
      if (subjectId === second.id) return route.fulfill({ status: 409, json: { error: reason } })
      const issueLink = await seedIssueLink({
        integrationId,
        credentialId: subjectId,
        repository: REPOSITORY,
        number: subjectId === first.id ? '61' : '63',
      })
      await route.fulfill({ status: 201, json: { issueLink } })
    })
    await toolbar.getByRole('button', { name: '3 件の Issue を作成' }).click()

    await expect(first.rows.getByRole('link', { name: 'Issue #61' })).toHaveCount(2)
    await expect(third.rows.getByRole('link', { name: 'Issue #63' })).toBeVisible()
    await expect(second.rows.getByRole('alert')).toHaveText(reason)
    await expect(page.getByText('1 件の Issue を作成できませんでした')).toBeVisible()
    expect([...requested].sort()).toEqual([first.id, second.id, third.id].sort())

    // 失敗したものと対象外のものが選択に残り、そのままやり直せる
    await expect(checkboxOf(second).first()).toBeChecked()
    await expect(noteOnly).toBeChecked()
    await expect(toolbar).toContainText('2 件を選択中')
    await page.unroute('**/api/issue-links')
    await page.route('**/api/issue-links', async (route) => {
      const issueLink = await seedIssueLink({
        integrationId,
        credentialId: second.id,
        repository: REPOSITORY,
        number: '62',
      })
      await route.fulfill({ status: 201, json: { issueLink } })
    })
    await toolbar.getByRole('button', { name: '1 件の Issue を作成' }).click()
    await expect(second.rows.getByRole('link', { name: 'Issue #62' })).toBeVisible()
    await expect(second.rows.getByRole('alert')).toHaveCount(0)
    await expect(page.getByText('Issue を作成できませんでした')).toHaveCount(0)
    await expect(toolbar).toBeHidden()
  })

  test('まとめて作成している途中で GitHub に接続できなくなったら、残りを作らずに止める', async ({ page, request }) => {
    await seedIssueIntegration(uniqueName('GitHub-Issues'), REPOSITORY)
    const fixture = await createServiceFixture(request)
    const prefix = uniqueName('halt')
    for (const suffix of ['a', 'b']) {
      const credential = await createCredential(request, fixture, { name: `${prefix}-${suffix}` })
      const plan = await request.post(`/api/inventory/credentials/${credential.id}/planned-action`, {
        data: { plannedAction: 'revoke' },
      })
      expect(plan.ok()).toBe(true)
    }
    let requestCount = 0
    await page.route('**/api/issue-links', (route) => {
      requestCount += 1
      return route.fulfill({ status: 502, json: { error: 'GitHub に接続できませんでした' } })
    })

    await showOnlyTasks(page, prefix)
    await page.goto('/inbox')
    await page.getByRole('checkbox', { name: 'このページをすべて選択' }).click()
    await page.getByRole('button', { name: '2 件の Issue を作成' }).click()

    await expect(page.getByText('途中で止めました')).toBeVisible()
    await expect(page.getByText('GitHub に接続できませんでした')).toHaveCount(1)
    await expect(page.getByText('2 件を選択中')).toBeVisible()
    expect(requestCount).toBe(1)
  })

  test('まとめて作成している間は行から作成できず、一覧が切り替わると残りを作らない', async ({ page, request }) => {
    const { integrationId } = await seedIssueIntegration(uniqueName('GitHub-Issues'), REPOSITORY)
    const fixture = await createServiceFixture(request)
    const prefix = uniqueName('leave')
    const ids: string[] = []
    for (const suffix of ['a', 'b']) {
      const credential = await createCredential(request, fixture, { name: `${prefix}-${suffix}` })
      const plan = await request.post(`/api/inventory/credentials/${credential.id}/planned-action`, {
        data: { plannedAction: 'revoke' },
      })
      expect(plan.ok()).toBe(true)
      ids.push(credential.id)
    }
    const requested: string[] = []
    const reason = '作成できたか確認しています'
    let respond = () => {}
    const held = new Promise<void>((resolve) => {
      respond = resolve
    })
    await page.route('**/api/issue-links', async (route) => {
      requested.push((route.request().postDataJSON() as { subjectId: string }).subjectId)
      await held
      await route.fulfill({ status: 409, json: { error: reason } })
    })

    await showOnlyTasks(page, prefix)
    await page.goto('/inbox?tab=revoke_pending')
    await page.getByRole('checkbox', { name: 'このページをすべて選択' }).click()
    await page.getByRole('button', { name: '2 件の Issue を作成' }).click()
    await expect(page.getByText('0 / 2')).toBeVisible()
    await expect(page.getByRole('listitem').getByRole('button', { name: 'Issue を作成' })).toBeDisabled()

    // サイドバーからは、画面を離れずに一覧だけが切り替わる
    await page.getByRole('link', { name: 'Task', exact: true }).click()
    await expect(page).not.toHaveURL(/revoke_pending/)
    await expect(page.getByText('0 / 2')).toBeHidden()
    await expect(page.getByRole('checkbox', { name: 'このページをすべて選択' })).toBeEnabled()
    await expect(page.getByText('件を選択中')).toBeHidden()
    respond()
    await expect(page.getByText(reason)).toBeVisible()
    await expect(page.getByRole('button', { name: '作成中...' })).toBeHidden()
    expect(requested).toHaveLength(1)

    // 後から同期で Issue が見つかれば、前の失敗は出さない
    await seedIssueLink({ integrationId, credentialId: requested[0]!, repository: REPOSITORY, number: '71' })
    expect(ids).toContain(requested[0])
    await page.getByRole('button', { name: /^廃止予定/ }).click()
    await expect(page.getByRole('link', { name: 'Issue #71' })).toBeVisible()
    await expect(page.getByText(reason)).toBeHidden()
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

  test('チームのメンバーは、自分のチームの Issue のラベルだけを変更できる', async ({ browser, request }) => {
    const mine = await createTeam(request, uniqueName('label-team'))
    const other = await createTeam(request, uniqueName('label-team'))
    expect((await request.post(`/api/teams/${mine.id}/members`, { data: { userId: E2E_LOGIN_MEMBER_USER.id } })).ok()).toBe(true)
    expect((await request.put(`/api/teams/${other.id}/issue-labels`, { data: { integrationType: 'github_issues', labels: ['team:other'] } })).ok()).toBe(true)
    await seedIssueIntegration(uniqueName('GitHub Issues'), REPOSITORY)

    const context = await browser.newContext({ storageState: MEMBER_STORAGE_STATE_PATH })
    const page = await context.newPage()
    const section = page.getByTestId('team-issue-labels-section')

    await page.goto(`/teams/${other.id}`)
    await expect(section.getByText('team:other')).toBeVisible()
    await expect(section.getByRole('button')).toHaveCount(0)
    const denied = await context.request.put(`/api/teams/${other.id}/issue-labels`, {
      data: { integrationType: 'github_issues', labels: [] },
    })
    expect(denied.status()).toBe(403)

    await page.goto(`/teams/${mine.id}`)
    await expect(section.getByRole('link', { name: REPOSITORY })).toBeVisible()
    await section.getByRole('button', { name: 'GitHub Issues のラベルを変更' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(REPOSITORY)).toBeVisible()
    const input = dialog.getByRole('textbox', { name: 'ラベル' })
    await input.fill('a'.repeat(51))
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(dialog.getByText('ラベルは 50 文字以内で入力してください')).toBeVisible()

    await input.fill('security、 team:platform')
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(dialog).toBeHidden()
    await page.reload()
    await expect(section.getByText('security, team:platform')).toBeVisible()
    await context.close()
  })

  test('Issue 用の接続がなければ、チームの画面に Issue のラベルを出さない', async ({ page, request }) => {
    await clearIssueIntegration()
    const team = await createTeam(request, uniqueName('label-team'))
    const loaded = page.waitForResponse(`**/api/teams/${team.id}/issue-labels`)
    await page.goto(`/teams/${team.id}`)
    expect(await (await loaded).json()).toMatchObject({ integrations: [] })
    await expect(page.getByTestId('team-slack-channels-section')).toBeVisible()
    await expect(page.getByTestId('team-issue-labels-section')).toBeHidden()
  })

  test('既定のラベルを変更し、変更履歴で確認できる', async ({ page }) => {
    const { integrationId } = await seedIssueIntegration(uniqueName('GitHub Issues'), REPOSITORY)
    const label = uniqueName('triage')

    await page.goto(`/integrations/${integrationId}`)
    const row = page.getByTestId('integration-setting-row').filter({ hasText: '既定のラベル' })
    await row.getByRole('button', { name: '変更する' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('既定のラベル').fill(`security, ${label}`)
    await dialog.getByRole('button', { name: '保存する' }).click()
    await expect(dialog).toBeHidden()
    await expect(row).toContainText(`security, ${label}`)

    await page.getByRole('link', { name: '変更履歴' }).click()
    await expect(page.getByText(`security, ${label}`)).toBeVisible()
  })
})
