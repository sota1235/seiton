import { test, expect } from '@playwright/test'
import { E2E_ADMIN_USER } from './env'
import {
  assignLocationToIntegration,
  createCredential,
  createLocation,
  createServiceFixture,
  createTeam,
  seedCredentialIssuerState,
  seedIntegrationOnly,
  seedLocationArchivedByDisabledApi,
  seedLocationOwnersFromLabels,
  showOnlyTasks,
  uniqueName,
} from './helpers'

/**
 * Credential / Location のライフサイクル再編（docs/specs/spec-inventory-lifecycle.md）の E2E。
 * issuer_* 列はスキャナ専用でアプリの API からは書けないため、
 * seedCredentialIssuerState で DB を直接更新して発行元同期の状態を再現する。
 */
test.describe('発行元同期の状態と操作ガード', () => {
  test('発行元で有効なうちはアーカイブできず、失効を確認するとアーカイブできる', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const { integrationId } = await seedIntegrationOnly(uniqueName('IssuerGuardInt'))
    await seedCredentialIssuerState(credential.id, {
      sourceIntegrationId: integrationId,
      issuerStatus: 'active',
    })

    // UI: アーカイブボタンが無効化される（spec §7 のガード）
    await page.goto(`/inventory/credentials/${credential.id}`)
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeDisabled()

    // API 直叩きでも 409 で拒否される（UI の無効化だけに依存しない）
    const res = await request.delete(`/api/inventory/credentials/${credential.id}`)
    expect(res.status()).toBe(409)
    const body = await res.json()
    // 文言ではなく安定したコードで判定する（文言変更で E2E を壊さない）
    expect(body.code).toBe('ISSUER_STILL_ACTIVE')

    // 発行元での失効をスキャナが検知した状態にすると、表示が変わりアーカイブできる
    await seedCredentialIssuerState(credential.id, { issuerStatus: 'revoked' })
    await page.reload()
    await expect(page.getByText('失効済み（発行元）', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'アーカイブする' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'アーカイブする' }).click()
    await expect(page.getByText('アーカイブ済み', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '復元する' })).toBeVisible()
  })

  test('存在しか分からない連携の Credential も、発行元に存在する間はアーカイブできず、消えたら可能になる', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const { integrationId } = await seedIntegrationOnly(uniqueName('PresenceGuardInt'))
    // 状態が取れないクラス: issuer_status は null のまま、存在だけが同期される
    await seedCredentialIssuerState(credential.id, {
      sourceIntegrationId: integrationId,
      issuerStatus: null,
      issuerMissingSince: null,
    })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await expect(page.getByText('発行元に存在することを', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeDisabled()

    // スキャンで一覧から消えたことが記録されると、表示が変わりアーカイブできる
    await seedCredentialIssuerState(credential.id, { issuerMissingSince: new Date() })
    await page.reload()
    await expect(page.getByText('発行元で未確認', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'アーカイブする' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'アーカイブする' }).click()
    await expect(page.getByRole('button', { name: '復元する' })).toBeVisible()
  })

  test('由来のインテグレーションを切断すると、発行元に存在していてもアーカイブできる', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const { integrationId } = await seedIntegrationOnly(uniqueName('DisconnectedGuardInt'))
    await seedCredentialIssuerState(credential.id, {
      sourceIntegrationId: integrationId,
      issuerStatus: null,
      issuerMissingSince: null,
    })

    // 切断（データ保持）で同期が止まる
    const disconnectRes = await request.delete(`/api/integrations/${integrationId}`)
    expect(disconnectRes.status()).toBe(204)

    await page.goto(`/inventory/credentials/${credential.id}`)
    await expect(page.getByText('切断済み。同期は停止しています', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeEnabled()
    const res = await request.delete(`/api/inventory/credentials/${credential.id}`)
    expect(res.status()).toBe(200)
  })

  test('アーカイブ後も発行元に存在する Credential は「アーカイブ後も存在」タスクに出る', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const { integrationId } = await seedIntegrationOnly(uniqueName('ArchivedPresentInt'))

    // 手動管理のうちにアーカイブし、その後スキャンが発行元での存在を同期した状態を再現する
    const archiveRes = await request.delete(`/api/inventory/credentials/${credential.id}`)
    expect(archiveRes.ok()).toBe(true)
    await seedCredentialIssuerState(credential.id, {
      sourceIntegrationId: integrationId,
      issuerStatus: null,
      issuerMissingSince: null,
    })

    await page.goto('/inbox?tab=archived_but_present')
    const card = page.getByRole('listitem').filter({ hasText: fixture.serviceName })
    await expect(card).toBeVisible()
    await expect(card.getByText('発行元にまだキーがあります', { exact: false })).toBeVisible()
  })

  test('発行元の一覧から消えた Credential は「発行元で未確認」と表示されタスクに出る', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    await seedCredentialIssuerState(credential.id, {
      issuerMissingSince: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await expect(page.getByText('発行元で未確認', { exact: true })).toBeVisible()

    await page.goto('/inbox?tab=issuer_missing')
    const card = page.getByRole('listitem').filter({ hasText: fixture.serviceName })
    await expect(card).toBeVisible()
    await expect(card.getByText('発行元の一覧から消えました', { exact: false })).toBeVisible()
  })

  test('発行元で失効した Credential は「発行元で失効」タスクに設置先の数と共に出る', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const linkRes = await request.post(`/api/inventory/credentials/${credential.id}/links`, {
      data: { locationId: location.id },
    })
    expect(linkRes.ok()).toBe(true)
    await seedCredentialIssuerState(credential.id, { issuerStatus: 'expired' })

    await page.goto('/inbox?tab=issuer_dead')
    const card = page.getByRole('listitem').filter({ hasText: fixture.serviceName })
    await expect(card).toBeVisible()
    await expect(card.getByText('発行元の状態: 期限切れ')).toBeVisible()
    await expect(card.getByText('設置先 1 箇所から取り除き', { exact: false })).toBeVisible()
  })

  test('無効化されただけの Credential は、発行元での削除を促す', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    await seedCredentialIssuerState(credential.id, { issuerStatus: 'inactive' })

    await page.goto('/inbox?tab=issuer_dead')
    const card = page.getByRole('listitem').filter({ hasText: fixture.serviceName })
    await expect(card.getByText('発行元の状態: 無効化')).toBeVisible()
    await expect(card.getByText('発行元で削除してからアーカイブしてください', { exact: false })).toBeVisible()
  })

  test('廃止予定タスクは発行元での失効を検知すると自動で消え、発行元で失効タスクに引き継がれる', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const planRes = await request.post(
      `/api/inventory/credentials/${credential.id}/planned-action`,
      { data: { plannedAction: 'revoke' } },
    )
    expect(planRes.ok()).toBe(true)

    await page.goto('/inbox?tab=revoke_pending')
    const pendingCard = page.getByRole('listitem').filter({ hasText: fixture.serviceName })
    await expect(pendingCard).toBeVisible()
    await expect(pendingCard.getByText('発行元のコンソールで失効させてください', { exact: false })).toBeVisible()

    // スキャナが発行元での失効を検知した状態にすると、督促（廃止予定）は自動で解消される
    await seedCredentialIssuerState(credential.id, { issuerStatus: 'revoked' })
    await page.reload()
    // 一覧の読み込み中に成立しないよう、読み込みが終わると出る件数つきのタブを待つ
    await expect(page.getByRole('button', { name: /^すべて \d+/ })).toBeVisible()
    await expect(pendingCard).toBeHidden()

    await page.goto('/inbox?tab=issuer_dead')
    await expect(page.getByRole('listitem').filter({ hasText: fixture.serviceName })).toBeVisible()
  })
})

test.describe('導出タスク（リンクは削除しない設計の検証）', () => {
  test('設置先の Location がすべてアーカイブされると「設置先が全滅」タスクに出る', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const linkRes = await request.post(`/api/inventory/credentials/${credential.id}/links`, {
      data: { locationId: location.id },
    })
    expect(linkRes.ok()).toBe(true)

    const archiveRes = await request.delete(`/api/inventory/locations/${location.id}`)
    expect(archiveRes.ok()).toBe(true)

    await page.goto('/inbox?tab=links_all_dead')
    const card = page.getByRole('listitem').filter({ hasText: fixture.serviceName })
    await expect(card).toBeVisible()
    await expect(card.getByText('設置先の Location がすべてなくなりました', { exact: false })).toBeVisible()
  })

  test('設置先の API が無効化されると、中のシークレットの掃除を案内する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const linkRes = await request.post(`/api/inventory/credentials/${credential.id}/links`, {
      data: { locationId: location.id },
    })
    expect(linkRes.ok()).toBe(true)
    await seedLocationArchivedByDisabledApi(location.id)

    await page.goto('/inbox?tab=links_all_dead')
    const card = page.getByRole('listitem').filter({ hasText: fixture.serviceName })
    await expect(card.getByText('設置先の API が無効になり', { exact: false })).toBeVisible()

    await page.goto(`/inventory/${location.id}`)
    await expect(page.getByText('設置先の API が無効になったため、アーカイブされました', { exact: false })).toBeVisible()
  })

  test('リンクされた Credential がすべてアーカイブされた Location は「失効鍵が残存」タスクに出る', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const identifier = uniqueName('loc')
    const location = await createLocation(request, fixture, identifier)
    const linkRes = await request.post(`/api/inventory/credentials/${credential.id}/links`, {
      data: { locationId: location.id },
    })
    expect(linkRes.ok()).toBe(true)

    const archiveRes = await request.delete(`/api/inventory/credentials/${credential.id}`)
    expect(archiveRes.ok()).toBe(true)

    await page.goto('/inbox?tab=dead_key_deployed')
    const card = page.getByRole('listitem').filter({ hasText: identifier })
    await expect(card).toBeVisible()
    await expect(card.getByText('設置先から取り除いてください', { exact: false })).toBeVisible()
  })
})

test.describe('アーカイブと復元', () => {
  test('同一識別子の Location を作り直した後は、アーカイブ済みの復元が衝突として拒否される', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    const archived = await createLocation(request, fixture, identifier)
    const archiveRes = await request.delete(`/api/inventory/locations/${archived.id}`)
    expect(archiveRes.ok()).toBe(true)

    // アーカイブ済み行は一意制約の対象外のため、同じ識別子で作り直せる（spec §9）
    await createLocation(request, fixture, identifier)

    await page.goto(`/inventory/${archived.id}`)
    await page.getByRole('button', { name: '復元する' }).click()
    // Next.js の route announcer も role=alert を持つため、文言で特定する
    await expect(
      page.getByText('復元に失敗しました: 同じ識別子の location が既に存在するため復元できません'),
    ).toBeVisible()
  })

  test('アーカイブ・復元・廃止予定の操作が監査履歴に表示される', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '廃止予定にする' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '廃止予定にする' }).click()
    await expect(page.getByText('廃止予定に変更した', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'アーカイブする' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'アーカイブする' }).click()
    await expect(page.getByText('Credential をアーカイブ', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: '復元する' }).click()
    await expect(page.getByText('Credential を復元', { exact: true })).toBeVisible()
  })
})

test.describe('モバイル幅の Task 一覧', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('長い識別ヒントでもバッジが潰れず、ページが横に広がらない', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('PRODUCTION_STRIPE_WEBHOOK_SIGNING_SECRET_FOR_THE_LEGACY_SYSTEM')
    await createLocation(request, fixture, identifier)
    // GCP SA キー等の実データではヒントが 40 文字になる
    const credential = await createCredential(request, fixture, {
      identifierHint: '60d3bf5bc15fee8c129b82f672f1153da46d0213',
    })
    const planRes = await request.post(
      `/api/inventory/credentials/${credential.id}/planned-action`,
      { data: { plannedAction: 'revoke' } },
    )
    expect(planRes.ok()).toBe(true)

    await showOnlyTasks(page, fixture.serviceName)
    // バッジは「すべて」のタブで出る
    await page.goto('/inbox')
    // 同じ Credential が「Note未紐付け」にも出るため、種別でも絞る
    const card = page.getByRole('listitem').filter({ hasText: fixture.serviceName }).filter({ hasText: '廃止予定' })
    await expect(card).toBeVisible()

    // バッジは 1 行で表示される（潰れて縦書きにならない）
    const badge = card.getByText('廃止予定', { exact: true })
    await expect(badge).toBeVisible()
    await expect
      .poll(async () => (await badge.boundingBox())?.height ?? Number.POSITIVE_INFINITY)
      .toBeLessThan(30)

    // 区切りのない長い識別子も折り返す
    await expect(page.getByRole('listitem').filter({ hasText: identifier })).toBeVisible()

    // ヒントが省略され、横スクロールしない
    await expect
      .poll(() =>
        // スクロールするのはページ全体ではなく main
        page.getByRole('main').evaluate((main) => main.scrollWidth - main.clientWidth),
      )
      .toBeLessThanOrEqual(0)
  })
})

test('ラベルから設定されたオーナーチームと管理者を表示し、管理者は画面から外せない', async ({
  page,
  request,
}) => {
  const fixture = await createServiceFixture(request)
  const location = await createLocation(request, fixture, uniqueName('labeled-secret'))
  const { integrationId } = await seedIntegrationOnly(uniqueName('LabelInt'), 'aws')
  await assignLocationToIntegration(location.id, integrationId)
  const teamName = uniqueName('LabelTeam')
  const team = await createTeam(request, teamName)
  await seedLocationOwnersFromLabels(location.id, {
    teamId: team.id,
    adminUserId: E2E_ADMIN_USER.id,
  })

  await page.goto(`/inventory/${location.id}`)
  await expect(page.getByText(teamName)).toBeVisible()
  await expect(page.getByText('ラベルから設定')).toBeVisible()
  const removeButton = page.getByRole('button', { name: `${E2E_ADMIN_USER.name} を管理者から外す` })
  await expect(removeButton).toBeDisabled()
  // 「最後の管理者」ではなく、ラベルが理由で外せないことを伝える
  await expect(removeButton).toHaveAttribute(
    'title',
    '外すには、接続先のラベルを変更してからスキャンしてください',
  )

  // 画面の無効化だけに頼らず、API でも拒否する
  const res = await request.delete(`/api/inventory/${location.id}/admins`, {
    data: { userId: E2E_ADMIN_USER.id },
  })
  expect(res.status()).toBe(409)
})
