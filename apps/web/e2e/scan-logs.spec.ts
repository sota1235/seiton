import { expect, test } from '@playwright/test'
import { seedIntegrationOnly, seedIntegrationWithScanLogs, uniqueName } from './helpers'

test.describe('スキャン履歴', () => {
  test('カードからスキャン履歴を開き、一覧と失敗の詳細を確認できる', async ({ page }) => {
    const displayName = uniqueName('ScanLogE2E')
    const { failedErrorMessage } = await seedIntegrationWithScanLogs(displayName)

    await page.goto('/integrations')
    const card = page.getByTestId('integration-card').filter({ hasText: displayName })
    await expect(card).toBeVisible()

    // カードには最新の実行のステータスが表示され、失敗時は履歴へのリンクになる。
    // データの鮮度を示す「最終スキャン」（最後に完走した日時）も残る
    await expect(card.getByText(/最終スキャン:/)).toBeVisible()
    await expect(card.getByRole('link', { name: /最新の実行:.*（失敗）/ })).toBeVisible()

    await card.getByRole('link', { name: 'スキャン履歴' }).click()

    await expect(page.getByRole('heading', { name: 'スキャン履歴' })).toBeVisible()
    await expect(page.getByText(displayName, { exact: false })).toBeVisible()

    // 新しい順に 2 実行が表示される（1 行目: 失敗の手動実行、2 行目: 成功のスケジュール実行）
    const rows = page.getByTestId('scan-log-row')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0).getByText('失敗', { exact: true })).toBeVisible()
    await expect(rows.nth(0).getByText('手動（E2E Admin）')).toBeVisible()
    await expect(rows.nth(1).getByText('成功', { exact: true })).toBeVisible()
    await expect(rows.nth(1).getByText('スケジュール')).toBeVisible()

    // 失敗行を展開するとエラーメッセージと明細（entries）が表示される
    await rows.nth(0).getByRole('button', { name: '詳細を表示' }).click()
    await expect(page.getByText(failedErrorMessage, { exact: true })).toBeVisible()
    await expect(page.getByText('GitHub インテグレーションのスキャンを開始しました')).toBeVisible()
    await expect(page.getByText(`スキャンが失敗しました: ${failedErrorMessage}`)).toBeVisible()

    // 成功行を展開するとリソース種別ごとの内訳が表示される
    await rows.nth(1).getByRole('button', { name: '詳細を表示' }).click()
    const summaryTable = page.getByTestId('scan-summary')
    await expect(summaryTable).toBeVisible()
    await expect(summaryTable.getByText('GitHub Secrets')).toBeVisible()
    await expect(summaryTable.getByText('Deploy Key', { exact: true })).toBeVisible()
  })

  test('履歴のないインテグレーションでは空状態が表示される', async ({ page }) => {
    const displayName = uniqueName('ScanLogNoneE2E')
    const { integrationId } = await seedIntegrationOnly(displayName)

    await page.goto(`/integrations/${integrationId}/scan-logs`)
    await expect(page.getByRole('heading', { name: 'スキャン履歴' })).toBeVisible()
    await expect(page.getByText('まだスキャンが実行されていません。')).toBeVisible()
  })
})
