import { expect, test } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER } from './env'
import { createCredential, createLocation, createServiceFixture, uniqueName } from './helpers'

test.describe('Inventory', () => {
  test('Location を手動追加できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')

    await page.goto('/inventory')
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Location を手動追加')).toBeVisible()
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()

    // 検索で絞り込み、一覧に表示されることを確認
    await page.getByPlaceholder('識別子で検索...').fill(identifier)
    await expect(page.getByText(identifier)).toBeVisible()
  })

  test('Credential を追加できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)

    await page.goto('/inventory?tab=credentials')
    await page.getByRole('button', { name: 'Credential を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('キータイプ').selectOption({ label: fixture.keyTypeName })
    await dialog.getByPlaceholder('例: CI/CD デプロイ用').fill('E2E テスト用キー')
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByPlaceholder('サービス名で検索...').fill(fixture.serviceName)
    await expect(page.getByRole('row').filter({ hasText: fixture.serviceName })).toBeVisible()
  })

  test('Location を手動追加すると作成者が管理者に設定される', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')

    await page.goto('/inventory')
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    // 管理者の既定値としてログイン中のユーザーが選択されている
    await expect(dialog.getByText(E2E_ADMIN_USER.name)).toBeVisible()
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByPlaceholder('識別子で検索...').fill(identifier)
    await page.getByRole('link', { name: identifier }).click()

    await expect(
      page.getByRole('region', { name: '管理者' }).getByText(E2E_ADMIN_USER.email),
    ).toBeVisible()
  })

  test('Credential 作成時に管理者を追加できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)

    await page.goto('/inventory?tab=credentials')
    await page.getByRole('button', { name: 'Credential を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('キータイプ').selectOption({ label: fixture.keyTypeName })

    // 既定の自分に加えて、もう 1 人を管理者に指定する
    await expect(dialog.getByText(E2E_ADMIN_USER.name)).toBeVisible()
    await dialog.getByPlaceholder('ユーザーを検索...').fill(E2E_MEMBER_USER.name)
    await dialog.getByRole('button', { name: new RegExp(E2E_MEMBER_USER.email) }).click()
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByPlaceholder('サービス名で検索...').fill(fixture.serviceName)
    await page.getByRole('link', { name: fixture.serviceName }).click()

    const adminSection = page.getByRole('region', { name: '管理者' })
    await expect(adminSection.getByText(E2E_ADMIN_USER.email)).toBeVisible()
    await expect(adminSection.getByText(E2E_MEMBER_USER.email)).toBeVisible()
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
    await page
      .getByRole('dialog')
      .getByRole('button', { name: new RegExp(fixture.serviceName) })
      .click()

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
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '手動で追加' }).click()
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()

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
