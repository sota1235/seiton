import { test, expect } from '@playwright/test'
import {
  assignLocationToIntegration,
  countIntegrationRows,
  createLocation,
  createServiceFixture,
  seedIntegrationOnly,
  seedIntegrationWithScanLogs,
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
    await page.goto('/integrations')
    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await card.getByRole('button', { name: '切断', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('インテグレーションの切断')).toBeVisible()
    await dialog.getByRole('button', { name: '切断する' }).click()
    await expect(card).toBeHidden()

    // 検出データは残り、詳細も閲覧できる
    const detailRes = await request.get(`/api/inventory/${location.id}`)
    expect(detailRes.status()).toBe(200)

    // 「切断済み連携由来」タスクとして表示され、詳細への導線がある
    await page.goto('/inbox?tab=integration_disconnected')
    const taskCard = page.getByRole('link').filter({ hasText: identifier })
    await expect(taskCard).toBeVisible()
    await expect(taskCard.getByText(`連携: ${displayName}`)).toBeVisible()
    await expect(
      taskCard.getByText('切断された連携の検出データです', { exact: false }),
    ).toBeVisible()

    // 切断済みインテグレーションへの手動スキャンは 409 で拒否される
    const scanRes = await request.post(`/api/integrations/${integrationId}/scan`)
    expect(scanRes.status()).toBe(409)
    const scanBody = await scanRes.json()
    expect(scanBody.error).toBe('このインテグレーションは切断済みです')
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

    await page.goto('/integrations')
    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await card.getByRole('button', { name: '切断', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('スキャンで検出された Location / Credential も削除する').check()
    // 取り消せない操作であることの警告を確認してから実行する
    await expect(dialog.getByText('この操作は取り消せません', { exact: false })).toBeVisible()
    await dialog.getByRole('button', { name: '切断する' }).click()
    await expect(card).toBeHidden()

    // 行削除（soft delete ではない）: 連携・Location・スキャン履歴が消えている
    await expect
      .poll(() => countIntegrationRows(integrationId))
      .toEqual({ integrations: 0, locations: 0, scanLogs: 0 })

    // 検出データの詳細も参照できなくなる
    const detailRes = await request.get(`/api/inventory/${location.id}`)
    expect(detailRes.status()).toBe(404)
  })
})
