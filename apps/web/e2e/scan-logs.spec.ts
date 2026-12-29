import { expect, test } from '@playwright/test'
import {
  seedIntegrationOnly,
  seedIntegrationWithManyScanLogs,
  seedIntegrationWithScanLogs,
  uniqueName,
} from './helpers'

test.describe('スキャン履歴', () => {
  test('一覧から詳細のスキャン履歴タブを開き、一覧と失敗の詳細を確認できる', async ({ page }) => {
    const displayName = uniqueName('ScanLogE2E')
    const { failedErrorMessage } = await seedIntegrationWithScanLogs(displayName)

    await page.goto('/integrations')
    const row = page.getByTestId('integration-row').filter({ hasText: displayName })
    await expect(row).toBeVisible()
    // 最新の実行が正常に終わっていない行には、ステータスが表示される
    await expect(row.getByText('スキャン失敗', { exact: true })).toBeVisible()

    await row.getByRole('link', { name: displayName }).click()
    // 詳細ページは dev サーバーの初回コンパイルを挟むことがあるため、遷移直後だけ長めに待つ
    await expect(page.getByRole('heading', { name: displayName })).toBeVisible({ timeout: 30_000 })

    // 詳細のヘッダーには最新の実行のステータスが表示され、失敗時は履歴へのリンクになる。
    // データの鮮度を示す「最終スキャン」（最後に完走した日時）も残る
    await expect(page.getByText(/最終スキャン:/)).toBeVisible()
    await expect(page.getByRole('link', { name: /最新の実行:.*（失敗）/ })).toBeVisible()

    await page.getByRole('link', { name: 'スキャン履歴' }).click()

    await expect(page.getByText('履歴は 90 日間保持されます。')).toBeVisible()
    await expect(page.getByRole('heading', { name: displayName })).toBeVisible()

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

    // 行のどこを押しても開閉できる
    await rows.nth(1).getByText('スケジュール').click()
    await expect(summaryTable).toBeHidden()
    await rows.nth(1).getByText('スケジュール').click()
    await expect(summaryTable).toBeVisible()
  })

  test('履歴のないインテグレーションでは空状態が表示される', async ({ page }) => {
    const displayName = uniqueName('ScanLogNoneE2E')
    const { integrationId } = await seedIntegrationOnly(displayName)

    await page.goto(`/integrations/${integrationId}/scan-logs`)
    await expect(page.getByText('まだスキャンが実行されていません。')).toBeVisible()
  })

  test('21 件目以降の履歴は、続きを読み込んで表示できる', async ({ page }) => {
    const { integrationId } = await seedIntegrationWithManyScanLogs(uniqueName('ScanLogMoreE2E'), 23)

    await page.goto(`/integrations/${integrationId}/scan-logs`)
    const rows = page.getByTestId('scan-log-row')
    await expect(rows).toHaveCount(20)

    const more = page.getByRole('button', { name: 'さらに表示する' })
    await more.click()

    // 抜けも重複もなく、新しい順に続く
    await expect(rows).toHaveCount(23)
    await expect(rows.nth(19)).toContainText('1020')
    await expect(rows.nth(20)).toContainText('1021')
    await expect(rows.nth(22)).toContainText('1023')
    await expect(more).toBeHidden()
  })
})
