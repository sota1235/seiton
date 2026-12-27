import { test, expect, type Page } from '@playwright/test'
import {
  assignLocationToIntegration,
  countIntegrationRows,
  createLocation,
  createServiceFixture,
  seedActiveScanLog,
  seedIntegrationOnly,
  seedIntegrationWithScanLogs,
  seedOtherOrganizationIntegration,
  uniqueName,
} from './helpers'

/**
 * インテグレーション切断の 2 経路（spec-inventory-lifecycle.md §8）の E2E。
 * スキャナ検出の Location は API で作成できないため、手動 Location を
 * assignLocationToIntegration でインテグレーション由来に付け替えて再現する。
 */
test.describe('インテグレーションの切断', () => {
  test('データ保持の切断では検出データが残り、切断済み連携由来タスクに出る', async ({
    page,
    request,
  }) => {
    const displayName = uniqueName('DisconnectKeep')
    const { integrationId } = await seedIntegrationOnly(displayName)
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    const location = await createLocation(request, fixture, identifier)
    await assignLocationToIntegration(location.id, integrationId)

    // UI で切断（チェックボックスはオフのまま = データ保持）
    await openIntegrationDetail(page, displayName)
    await page
      .getByTestId('integration-disconnect-section')
      .getByRole('button', { name: '切断', exact: true })
      .click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('インテグレーションの切断')).toBeVisible()
    await dialog.getByRole('button', { name: '切断する' }).click()
    // 切断後は一覧に戻り、行が消える
    await expect(page).toHaveURL(/\/integrations$/)
    await expect(page.getByTestId('integration-row').filter({ hasText: displayName })).toBeHidden()

    // 検出データは残り、詳細も閲覧できる
    const detailRes = await request.get(`/api/inventory/${location.id}`)
    expect(detailRes.status()).toBe(200)

    // 「切断済み連携由来」タスクとして表示され、詳細への導線がある
    await page.goto('/inbox?tab=integration_disconnected')
    const taskCard = page.getByRole('listitem').filter({ hasText: identifier })
    await expect(taskCard).toBeVisible()
    await expect(taskCard.getByText(`連携: ${displayName}`)).toBeVisible()
    await expect(
      taskCard.getByText('再接続するか、不要ならアーカイブしてください', { exact: false }),
    ).toBeVisible()

    // 切断済みインテグレーションへの手動スキャンは 409 で拒否される
    const scanRes = await request.post(`/api/integrations/${integrationId}/scan`)
    expect(scanRes.status()).toBe(409)
    const scanBody = await scanRes.json()
    expect(scanBody.error).toBe('このインテグレーションは切断済みです')
  })

  test('他の組織の接続は切断できず、検出データとスキャン履歴も残る', async ({ request }) => {
    const { integrationId } = await seedOtherOrganizationIntegration()

    const res = await request.delete(
      `/api/integrations/${integrationId}?deleteAssociatedData=true`,
    )

    expect(res.status()).toBe(404)
    expect(await countIntegrationRows(integrationId)).toEqual({
      integrations: 1,
      locations: 1,
      scanLogs: 1,
    })
  })

  test('スキャンの実行中は切断できず、エラーが表示されて接続が残る', async ({ page, request }) => {
    const displayName = uniqueName('DisconnectWhileScanning')
    const { integrationId } = await seedIntegrationOnly(displayName)
    await seedActiveScanLog(integrationId)

    await openIntegrationDetail(page, displayName)
    await page
      .getByTestId('integration-disconnect-section')
      .getByRole('button', { name: '切断', exact: true })
      .click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '切断する' }).click()

    // サーバー側で拒否され、詳細ページに留まってエラーが表示される
    await expect(
      page.getByTestId('integration-disconnect-section').getByText('スキャンの実行中は切断できません', { exact: false }),
    ).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/integrations/${integrationId}$`))
    // ボタンは再度押せる状態に戻る
    await expect(
      page.getByTestId('integration-disconnect-section').getByRole('button', { name: '切断', exact: true }),
    ).toBeEnabled()

    // 接続は残っており、API でも切断されていない
    await page.goto('/integrations')
    await expect(page.getByTestId('integration-row').filter({ hasText: displayName })).toBeVisible()
    const res = await request.get('/api/integrations')
    const body = (await res.json()) as { integrations: Array<{ id: string; status: string }> }
    expect(body.integrations.find((i) => i.id === integrationId)?.status).toBe('active')
  })

  test('完全削除の切断では検出データ・スキャン履歴・連携行がすべて消える', async ({
    page,
    request,
  }) => {
    const displayName = uniqueName('DisconnectPurge')
    const { integrationId } = await seedIntegrationWithScanLogs(displayName)
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    await assignLocationToIntegration(location.id, integrationId)

    await openIntegrationDetail(page, displayName)
    await page
      .getByTestId('integration-disconnect-section')
      .getByRole('button', { name: '切断', exact: true })
      .click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('スキャンで検出された Location / Credential も削除する').check()
    // 取り消せない操作であることの警告を確認してから実行する
    await expect(dialog.getByText('この操作は取り消せません', { exact: false })).toBeVisible()
    await dialog.getByRole('button', { name: '切断する' }).click()
    await expect(page).toHaveURL(/\/integrations$/)
    await expect(page.getByTestId('integration-row').filter({ hasText: displayName })).toBeHidden()

    // 行削除（soft delete ではない）: 連携・Location・スキャン履歴が消えている
    await expect
      .poll(() => countIntegrationRows(integrationId))
      .toEqual({ integrations: 0, locations: 0, scanLogs: 0 })

    // 検出データの詳細も参照できなくなる
    const detailRes = await request.get(`/api/inventory/${location.id}`)
    expect(detailRes.status()).toBe(404)
  })
})

/** 一覧の行から詳細ページ（切断の操作がある）を開く */
async function openIntegrationDetail(page: Page, displayName: string) {
  await page.goto('/integrations')
  await page
    .getByTestId('integration-row')
    .filter({ hasText: displayName })
    .getByRole('link', { name: displayName })
    .click()
  // 詳細ページは dev サーバーの初回コンパイルを挟むことがあるため、遷移直後だけ長めに待つ
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible({ timeout: 30_000 })
}
