import { expect, test } from '@playwright/test'
import { STORAGE_STATE_PATH } from './env'
import { createCredential, createLocation, createServiceFixture, uniqueName } from './helpers'

test.use({ storageState: STORAGE_STATE_PATH })

test.describe('Inventory', () => {
  test('Location を手動追加できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')

    await page.goto('/inventory')
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog.getByText('Location を手動追加')).toBeVisible()
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.locator('select').nth(0).selectOption({ label: fixture.serviceName })
    await dialog.locator('select').nth(1).selectOption({ label: fixture.locationTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()

    // 検索で絞り込み、一覧に表示されることを確認
    await page.getByPlaceholder('識別子で検索...').fill(identifier)
    await expect(page.getByText(identifier)).toBeVisible()
  })

  test('Credential を追加できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)

    await page.goto('/inventory?tab=credentials')
    await page.getByRole('button', { name: 'Credential を追加' }).click()
    const dialog = page.locator('dialog[open]')
    await dialog.locator('select').nth(0).selectOption({ label: fixture.serviceName })
    await dialog.locator('select').nth(1).selectOption({ label: fixture.keyTypeName })
    await dialog.getByPlaceholder('例: CI/CD デプロイ用').fill('E2E テスト用キー')
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByPlaceholder('サービス名で検索...').fill(fixture.serviceName)
    await expect(page.locator('tr').filter({ hasText: fixture.serviceName })).toBeVisible()
  })

  test('未紐付けの Location に既存の Credential を紐付けできる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    await createCredential(request, fixture)
    const location = await createLocation(request, fixture, uniqueName('loc'))

    await page.goto(`/inventory/${location.id}`)
    await expect(
      page.getByText('この NHI にはまだ Credential が紐付けられていません。'),
    ).toBeVisible()

    // 既存の Credential を選択して紐付け
    await page.getByRole('button', { name: 'Credential を登録する' }).click()
    const dialog = page.locator('dialog[open]')
    await dialog.getByRole('button', { name: new RegExp(fixture.serviceName) }).click()

    await expect(page.getByText('紐付けされた Credential')).toBeVisible()
  })

  test('Credential の情報を編集できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const newPurpose = uniqueName('purpose-edited')

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '編集' }).click()
    await page.getByPlaceholder('例: CI/CD デプロイ用').fill(newPurpose)
    await page.getByRole('button', { name: '保存する' }).click()

    // 情報セクションと監査履歴の両方に表示されるため first で確認
    await expect(page.getByText(newPurpose).first()).toBeVisible()
  })

  test('Credential に Location を手動追加し、紐付けを解除できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const identifier = uniqueName('loc')

    await page.goto(`/inventory/credentials/${credential.id}`)

    // 手動で Location を追加（作成と紐付けが同時に行われる）
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.locator('dialog[open]')
    await dialog.getByRole('button', { name: '手動で追加' }).click()
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.locator('select').nth(0).selectOption({ label: fixture.serviceName })
    await dialog.locator('select').nth(1).selectOption({ label: fixture.locationTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()
    await expect(page.getByText(identifier)).toBeVisible()

    // 紐付けを解除
    await page.getByRole('button', { name: '紐付けを解除', exact: true }).click()
    await expect(page.getByText('紐付けを解除しますか？')).toBeVisible()
    await page.getByRole('button', { name: '解除する' }).click()
    await expect(page.getByRole('link', { name: identifier })).toBeHidden()
  })

  test('Credential を削除できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '削除', exact: true }).click()
    await expect(page.getByText('Credential を削除しますか？')).toBeVisible()
    await page.getByRole('button', { name: '削除する' }).click()

    await expect(page).toHaveURL(/\/inventory$/)
  })
})
