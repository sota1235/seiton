import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER } from './env'
import { createCredential, createLocation, createServiceFixture, seedCredentialIssuerState, seedInputRequest, showOnlyTasks, uniqueName } from './helpers'

/** 応答を差し替えるテスト用の、0 件の応答 */
const EMPTY_TASKS = { tasks: [], pagination: { page: 1, limit: 50, totalCount: 0, totalPages: 0 } }

test.describe('タスク一覧', () => {
  test('未紐付けの Location がタスクとして表示され、詳細に遷移できる', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    const location = await createLocation(request, fixture, identifier)

    await page.goto('/inbox')
    // タブのアクセシブルネームは件数バッジ描画後「未紐付け N」になるため前方一致で指定
    // （「Note未紐付け」タブは先頭が異なるためマッチしない）
    await page.getByRole('button', { name: /^未紐付け/ }).click()

    await expect(page.getByText(identifier)).toBeVisible()
    await page.getByText(identifier).click()
    await expect(page).toHaveURL(new RegExp(`/inventory/${location.id}$`))
  })

  test('「自分のタスクだけ」で自分に割り当てられたタスクのみに絞り込める', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    // 作成時に管理者を指定しなければ作成者（＝ログイン中のユーザー）が管理者になる
    const myIdentifier = uniqueName('loc-mine')
    await createLocation(request, fixture, myIdentifier)
    // 他のユーザーだけを管理者にした Location は自分のタスクではない
    const othersIdentifier = uniqueName('loc-others')
    await createLocation(request, fixture, othersIdentifier, {
      adminUserIds: [E2E_MEMBER_USER.id],
    })

    await page.goto('/inbox?tab=unlinked')
    await expect(page.getByText(myIdentifier)).toBeVisible()
    await expect(page.getByText(othersIdentifier)).toBeVisible()

    await page.getByLabel('自分のタスクだけ').check()
    await expect(page).toHaveURL(/myTask=true/)
    await expect(page.getByText(myIdentifier)).toBeVisible()
    await expect(page.getByText(othersIdentifier)).toBeHidden()
  })

  test('有効期限とローテーションの期限が近い Credential が、期限の種類と一緒に表示される', async ({
    page,
    request,
  }) => {
    const daysFromNow = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000)
    // サービス名で行を見分けるため、Credential ごとにサービスを分ける
    const [expiring, rotating, notYet, shortPeriod, planned, expired] = await Promise.all(
      Array.from({ length: 6 }, () => createServiceFixture(request)),
    )
    const expiringCredential = await createCredential(request, expiring!)
    await seedCredentialIssuerState(expiringCredential.id, { issuerExpiresAt: daysFromNow(10.5) })
    const rotatingCredential = await createCredential(request, rotating!, { rotationPeriodDays: 90 })
    const rotate = await request.patch(`/api/inventory/credentials/${rotatingCredential.id}`, {
      data: { lastRotatedAt: daysFromNow(-69.5).toISOString() },
    })
    expect(rotate.ok()).toBe(true)
    const notYetCredential = await createCredential(request, notYet!)
    await seedCredentialIssuerState(notYetCredential.id, { issuerExpiresAt: daysFromNow(31) })
    // 間隔が短い鍵は、入れ替えた直後から「期限が近い」にはならない
    await createCredential(request, shortPeriod!, { rotationPeriodDays: 14 })
    const plannedCredential = await createCredential(request, planned!)
    await seedCredentialIssuerState(plannedCredential.id, { issuerExpiresAt: daysFromNow(5) })
    const plan = await request.post(`/api/inventory/credentials/${plannedCredential.id}/planned-action`, {
      data: { plannedAction: 'revoke' },
    })
    expect(plan.ok()).toBe(true)
    const expiredCredential = await createCredential(request, expired!)
    await seedCredentialIssuerState(expiredCredential.id, { issuerExpiresAt: daysFromNow(-1) })

    const card = (serviceName: string) => page.getByRole('listitem').filter({ hasText: serviceName })
    await showOnlyTasks(
      page, ...[expiring!, rotating!, notYet!, shortPeriod!, planned!, expired!].map(({ serviceName }) => serviceName),
    )

    await page.goto('/inbox')
    await page.getByRole('button', { name: /^期限が近い/ }).click()
    await expect(card(expiring!.serviceName)).toContainText('残り 10 日')
    await expect(card(expiring!.serviceName)).toContainText('有効期限:')
    await expect(card(rotating!.serviceName)).toContainText('次のローテーション:')
    await expect(card(rotating!.serviceName)).toContainText('残り 20 日')
    await expect(card(notYet!.serviceName)).toBeHidden()
    await expect(card(shortPeriod!.serviceName)).toBeHidden()
    await expect(card(planned!.serviceName)).toBeHidden()
    await expect(card(expired!.serviceName)).toBeHidden()

    await page.getByRole('button', { name: /^有効期限切れ/ }).click()
    await expect(card(expired!.serviceName)).toContainText('（1 日超過）')
    await expect(card(expiring!.serviceName)).toBeHidden()

    await card(expired!.serviceName).click()
    await expect(page).toHaveURL(new RegExp(`/inventory/credentials/${expiredCredential.id}$`))
    await expect(page.getByText('有効期限切れ', { exact: true })).toBeVisible()
  })

  test('前のタブの応答が遅れて届いても、選んだタブの一覧は上書きされない', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc-late')
    await createLocation(request, fixture, identifier)
    // 「Note未紐付け」のタブを出すための前提データ
    await createCredential(request, fixture)

    let releaseAll = () => {}
    const released = new Promise<void>((resolve) => {
      releaseAll = resolve
    })
    let settleAll = () => {}
    const settled = new Promise<void>((resolve) => {
      settleAll = resolve
    })
    await page.route('**/api/tasks?type=all&*', async (route) => {
      const response = await route.fetch()
      await released
      // 画面側が取得を中断していると fulfill は失敗する。それが期待どおりの動き
      await route.fulfill({ response }).catch(() => {})
      settleAll()
    })

    // 件数のあるタブだけが出るため、先に別のタブで件数を読み込んでから「すべて」に切り替える
    await page.goto('/inbox?tab=note_unattached')
    await expect(page.getByRole('button', { name: /^すべて \d+/ })).toBeVisible()
    await page.getByRole('button', { name: /^すべて/ }).click()
    await expect(page).toHaveURL(/tab=all/)
    await page.getByRole('button', { name: /^Note未紐付け/ }).click()
    await expect(page).toHaveURL(/tab=note_unattached/)

    releaseAll()
    await settled
    // 届いた応答の処理と描画が終わってから確かめる
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await expect(page.getByText(identifier)).toBeHidden()

    // 「未紐付け」のタブには出る（前提データが作られていることの確認）
    await page.getByRole('button', { name: /^未紐付け/ }).click()
    await expect(page.getByText(identifier)).toBeVisible()
  })

  test('Credential のタスクは名前を見出しにし、サービスと種別を添えて表示する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const name = uniqueName('cred')
    await createCredential(request, fixture, { name })

    await page.goto('/inbox?tab=note_unattached')
    const card = page.getByRole('listitem').filter({ hasText: name })
    await expect(card).toContainText(`${fixture.serviceName} / ${fixture.keyTypeName}`)
  })

  test('ページを送ると URL に残り、詳細から戻っても同じページを開く。種別を変えたら 1 ページ目に戻る', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc-page'))
    // ほかのテストが作るタスクで件数が変わらないよう、応答を差し替える。1 ページに 1 件、全 3 ページ
    let totalPages = 3
    await page.route('**/api/tasks?*', (route) => {
      const params = new URL(route.request().url()).searchParams
      const current = Number(params.get('page'))
      const task = {
        taskType: 'unlinked', locationId: location.id, identifier: `${params.get('type')} の ${current} ページ目`,
        serviceName: 'Svc', typeName: 'Repository', path: '', firstDetectedAt: new Date().toISOString(),
      }
      return route.fulfill({
        json: {
          tasks: current <= totalPages ? [task] : [], issueLinks: [], inputRequests: [], canManageIssues: false,
          counts: { all: totalPages, unlinked: totalPages },
          pagination: { page: current, limit: 1, totalCount: totalPages, totalPages },
        },
      })
    })

    await page.goto('/inbox')
    const pager = page.getByRole('navigation', { name: 'ページ送り' })
    await expect(page.getByText('all の 1 ページ目')).toBeVisible()
    await expect(pager.getByRole('button', { name: '前へ' })).toBeDisabled()
    await pager.getByRole('button', { name: '次へ' }).click()
    await expect(page).toHaveURL(/page=2/)
    await expect(pager).toContainText('2 / 3 ページ（全 3 件）')

    await page.getByText('all の 2 ページ目').click()
    await expect(page).toHaveURL(new RegExp(`/inventory/${location.id}$`))
    await page.goBack()
    await expect(page.getByText('all の 2 ページ目')).toBeVisible()

    await page.getByRole('button', { name: /^未紐付け/ }).click()
    await expect(page.getByText('unlinked の 1 ページ目')).toBeVisible()
    await expect(page).not.toHaveURL(/page=/)

    // 対応が進んで開いていたページがなくなったら、「タスクはありません」ではなく最後のページを開く
    totalPages = 2
    await page.goto('/inbox?tab=unlinked&page=3')
    await expect(page.getByText('unlinked の 2 ページ目')).toBeVisible()
    await expect(page).toHaveURL(/page=2/)
  })

  test('0 件の種別はタブに出さず、選んでいるタブは 0 件でも残す', async ({ page }) => {
    await page.route('**/api/tasks?*', (route) =>
      route.fulfill({ json: { ...EMPTY_TASKS, issueLinks: [], canManageIssues: false, counts: { all: 2, unlinked: 2, expired: 0, issuer_dead: 0 } } }),
    )
    await page.goto('/inbox?tab=issuer_dead')
    const tabs = page.getByRole('group', { name: 'タスクの種別' })
    await expect(tabs.getByRole('button')).toHaveText(['すべて2', '未紐付け2', '発行元で失効'])
    await expect(tabs.getByRole('button', { name: '発行元で失効' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('狭い画面でも、選んでいるタブが見える位置まで送られる', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await page.route('**/api/tasks?*', (route) =>
      route.fulfill({
        json: { ...EMPTY_TASKS, issueLinks: [], canManageIssues: false, counts: { all: 5, unlinked: 1, expired: 1, rotation_due: 1, issuer_dead: 1, archived_but_present: 1 } },
      }),
    )
    await page.goto('/inbox?tab=archived_but_present')
    await expect(page.getByRole('button', { name: /^すべて 5/ })).toBeAttached()
    await expect(page.getByRole('button', { name: /^アーカイブ後も存在/ })).toBeInViewport({ ratio: 0.9 })
  })

  test('取得に失敗したときは「タスクはありません」と表示せず、再読み込みで復帰できる', async ({ page }) => {
    let failing = true
    await page.route('**/api/tasks?*', (route) =>
      failing
        ? route.fulfill({ status: 500, json: { error: 'error' } })
        : route.fulfill({ json: { ...EMPTY_TASKS, issueLinks: [], canManageIssues: false, counts: {} } }),
    )
    await page.goto('/inbox')
    await expect(page.getByText('読み込みに失敗しました。')).toBeVisible()
    await expect(page.getByText('対応が必要なタスクはありません。')).toBeHidden()

    failing = false
    await page.getByRole('button', { name: '再読み込み' }).click()
    await expect(page.getByText('対応が必要なタスクはありません。')).toBeVisible()
  })
})

test.describe('Slack での入力の依頼', () => {
  test('管理者に依頼すると依頼中になり、「わからない」と回答されたらほかの人に依頼し直せる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc-request')
    const location = await createLocation(request, fixture, identifier, { adminUserIds: [E2E_MEMBER_USER.id] })
    // テスト環境には Slack の設定がないため、依頼できるかどうかだけを差し替える
    await page.route('**/api/tasks?*', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), canRequestInput: true } })
    })
    const row = page.getByRole('listitem').filter({ hasText: identifier })
    const dialog = page.getByRole('dialog')

    await page.goto('/inbox?tab=unlinked')
    await row.getByRole('button', { name: '入力を依頼' }).click()
    // Location の管理者が、はじめから選ばれている
    await expect(dialog.getByLabel('依頼する相手')).toHaveValue(E2E_MEMBER_USER.id)

    await page.route('**/api/input-requests', (route) =>
      route.fulfill({ status: 409, json: { error: '選んだ人の Slack アカウントが見つかりません' } }),
    )
    await dialog.getByRole('button', { name: '依頼を送る' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('選んだ人の Slack アカウントが見つかりません')

    await page.unroute('**/api/input-requests')
    await page.route('**/api/input-requests', async (route) => {
      expect(route.request().postDataJSON()).toEqual({ locationId: location.id, userId: E2E_MEMBER_USER.id })
      const inputRequest = await seedInputRequest({ locationId: location.id, status: 'waiting' })
      await route.fulfill({ status: 201, json: { inputRequest } })
    })
    await dialog.getByRole('button', { name: '依頼を送る' }).click()
    await expect(dialog).toBeHidden()
    await expect(row).toContainText(`${E2E_MEMBER_USER.name} さんに依頼中`)

    await seedInputRequest({ locationId: location.id, status: 'declined' })
    await page.goto('/inbox?tab=unlinked')
    await expect(row).toContainText(`${E2E_MEMBER_USER.name} さんは「わからない」と回答`)
    await expect(row.getByRole('button', { name: '依頼し直す' })).toBeVisible()
  })

  test('Slack が設定されていなければ、依頼のボタンを出さない', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc-no-slack')
    await createLocation(request, fixture, identifier)
    await page.goto('/inbox?tab=unlinked')
    const row = page.getByRole('listitem').filter({ hasText: identifier })
    await expect(row).toBeVisible()
    await expect(row.getByRole('button', { name: '入力を依頼' })).toBeHidden()
  })
})
