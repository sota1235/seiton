import { expect, test, type Page } from '@playwright/test'
import { seedOnePasswordIntegration, uniqueName } from './helpers'

const SCAN_STARTED = '変更を保存し、スキャンを開始しました。反映まで少しお待ちください'
const NEXT_SCAN = '変更を保存しました。インベントリへの反映は次のスキャンの完了後になります'

/** 「同期対象を管理」ダイアログを開く。ボタンには同期候補の件数が付く */
async function openDialog(page: Page) {
  await page.getByRole('button', { name: /^同期対象を管理する/ }).click()
  return page.getByRole('dialog')
}

test.describe('1Password の同期対象', () => {
  test('候補を承認・却下し、却下したアイテムを候補に戻せる', async ({ page }) => {
    const { integrationId } = await seedOnePasswordIntegration(uniqueName('1Password-Targets'), [
      { title: 'Deploy Token', status: 'pending' },
      { title: 'Personal Login', status: 'pending' },
      { title: 'Billing Key', status: 'pending' },
    ])
    await page.goto(`/integrations/${integrationId}`)
    const opener = page.getByRole('button', { name: /^同期対象を管理する/ })
    await expect(opener).toContainText('3')

    const dialog = await openDialog(page)
    const approve = dialog.getByRole('button', { name: '承認する' })
    // 選ぶまでは何も起きない
    await expect(approve).toBeDisabled()

    // 選んだアイテムだけを承認する。承認すると、反映のためのスキャンが始まる
    await dialog.getByRole('checkbox', { name: 'Deploy Token を選択' }).check()
    await approve.click()
    await expect(dialog.getByRole('heading', { name: '同期中（1 件）' })).toBeVisible()
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Deploy Token' }).getByRole('button', { name: '同期を解除する' })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: '同期候補（2 件）' })).toBeVisible()
    await expect(dialog.getByText(SCAN_STARTED)).toBeVisible()

    await dialog.getByRole('checkbox', { name: 'Personal Login を選択' }).check()
    await dialog.getByRole('button', { name: '却下する' }).click()
    await expect(dialog.getByRole('heading', { name: '却下済み（1 件）' })).toBeVisible()
    const dismissed = dialog.getByRole('listitem').filter({ hasText: 'Personal Login' })
    // 1Password でタグが付いたままの行は、消すと次のスキャンで候補に戻るため、削除を出さない
    await expect(dismissed.getByRole('button', { name: '削除する' })).toBeHidden()

    await dismissed.getByRole('button', { name: '候補に戻す' }).click()
    await expect(dialog.getByRole('heading', { name: '同期候補（2 件）' })).toBeVisible()
    await expect(dialog.getByRole('checkbox', { name: 'Personal Login を選択' })).not.toBeChecked()

    // 閉じたあとのボタンの件数にも反映され、読み込み直しても残る
    await dialog.getByRole('button', { name: '閉じる' }).click()
    await expect(opener).toContainText('2')
    await page.reload()
    await openDialog(page)
    await expect(dialog.getByRole('heading', { name: '同期中（1 件）' })).toBeVisible()
  })

  test('同期の解除は確認してから行い、案内は開き直すと消える', async ({ page }) => {
    const { integrationId } = await seedOnePasswordIntegration(uniqueName('1Password-Unsync'), [
      { title: 'Deploy Token', status: 'approved' },
      { title: 'Billing Key', status: 'approved' },
    ])
    await page.goto(`/integrations/${integrationId}`)
    const dialog = await openDialog(page)

    const deploy = dialog.getByRole('listitem').filter({ hasText: 'Deploy Token' })
    await deploy.getByRole('button', { name: '同期を解除する' }).click()
    await expect(deploy.getByText('このアイテムの Location は削除済みになります', { exact: false })).toBeVisible()
    await deploy.getByRole('button', { name: 'キャンセル' }).click()
    await expect(deploy.getByRole('button', { name: '解除する', exact: true })).toBeHidden()
    await expect(dialog.getByRole('heading', { name: '同期中（2 件）' })).toBeVisible()

    await deploy.getByRole('button', { name: '同期を解除する' }).click()
    await deploy.getByRole('button', { name: '解除する', exact: true }).click()
    await expect(dialog.getByRole('heading', { name: '却下済み（1 件）' })).toBeVisible()
    await expect(deploy.getByRole('button', { name: '候補に戻す' })).toBeVisible()
    await expect(dialog.getByText(SCAN_STARTED)).toBeVisible()

    // スキャンの終わりを待っている間の変更は、次のスキャンで反映すると案内する
    const billing = dialog.getByRole('listitem').filter({ hasText: 'Billing Key' })
    await billing.getByRole('button', { name: '同期を解除する' }).click()
    await billing.getByRole('button', { name: '解除する', exact: true }).click()
    await expect(dialog.getByText(NEXT_SCAN)).toBeVisible()

    // 前回の操作の案内を、開き直したダイアログに残さない
    await dialog.getByRole('button', { name: '閉じる' }).click()
    await openDialog(page)
    await expect(dialog.getByRole('heading', { name: '却下済み（2 件）' })).toBeVisible()
    await expect(dialog.getByText(NEXT_SCAN)).toBeHidden()
  })

  test('1Password から消えたアイテムとタグの外れたアイテムを見分け、片付けられる', async ({ page }) => {
    const { integrationId } = await seedOnePasswordIntegration(uniqueName('1Password-Cleanup'), [
      { title: 'Untagged Key', status: 'approved', tagRemoved: true },
      { title: 'Deleted Key', status: 'dismissed', missing: true },
      { title: 'New Key', status: 'pending' },
    ])
    await page.goto(`/integrations/${integrationId}`)
    const dialog = await openDialog(page)

    const untagged = dialog.getByRole('listitem').filter({ hasText: 'Untagged Key' })
    await expect(untagged).toContainText('タグが外れています')
    // 同期中の行は、先に同期を解除しないと消せない
    await expect(untagged.getByRole('button', { name: '削除する' })).toBeHidden()
    const deleted = dialog.getByRole('listitem').filter({ hasText: 'Deleted Key' })
    await expect(deleted).toContainText('未検出')

    await dialog.getByRole('checkbox', { name: 'New Key を選択' }).check()
    await dialog.getByRole('button', { name: '承認する' }).click()
    await expect(dialog.getByText(SCAN_STARTED)).toBeVisible()

    await deleted.getByRole('button', { name: '削除する' }).click()
    await expect(deleted).toBeHidden()
    // 行の削除はスキャンに関わらないため、直前の承認の案内を残さない
    await expect(dialog.getByText(SCAN_STARTED)).toBeHidden()
  })
})
