import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER, STORAGE_STATE_PATH } from './env'
import { createCredential, createNote, createServiceFixture, uniqueName } from './helpers'

test.use({ storageState: STORAGE_STATE_PATH })

test.describe('ノート管理', () => {
  test('ノートを作成し、メモとメタデータを編集できる', async ({ page }) => {
    const title = uniqueName('Note')

    // 作成 → 詳細画面へリダイレクト
    await page.goto('/notes')
    await page.getByRole('button', { name: 'ノートを作成' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog.getByText('ノートを作成')).toBeVisible()
    await dialog.getByPlaceholder('例: 決済基盤').fill(title)
    await dialog.getByRole('button', { name: '作成する' }).click()
    await expect(page).toHaveURL(/\/notes\/[^/]+$/)
    await expect(page.getByText(title)).toBeVisible()

    // メモ（body）を編集
    await page
      .getByRole('heading', { name: 'メモ' })
      .locator('..')
      .getByRole('button', { name: '編集' })
      .click()
    await page.locator('textarea').fill('E2E テストで書いたメモです。')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByText('E2E テストで書いたメモです。')).toBeVisible()

    // 保存後の再フェッチでセクションが再マウントされ編集状態が失われるレースを避けるため、
    // ページを読み込み直してから次の編集に進む
    await page.reload()

    // メタデータ（カテゴリ）を編集
    await page
      .getByRole('heading', { name: 'メタデータ' })
      .locator('..')
      .getByRole('button', { name: '編集' })
      .click()
    await page.locator('select').first().selectOption('system')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByText('システム')).toBeVisible()
  })

  test('ノートに Credential を紐付け・解除できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    await createCredential(request, fixture)
    const note = await createNote(request, uniqueName('Note'))

    await page.goto(`/notes/${note.id}`)

    // Credentials セクションから追加
    await page
      .getByRole('heading', { name: /^Credentials/ })
      .locator('..')
      .getByRole('button', { name: '追加', exact: true })
      .click()
    const picker = page.locator('dialog[open]')
    await expect(picker.getByText('Credential を追加')).toBeVisible()
    await picker.getByText(`${fixture.serviceName} / ${fixture.keyTypeName}`).click()
    await picker.getByRole('button', { name: '追加する' }).click()

    const credentialRow = page.locator('tr').filter({ hasText: fixture.serviceName })
    await expect(credentialRow).toBeVisible()

    // ノートから外す（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await credentialRow.getByRole('button', { name: 'ノートから外す' }).click()
    await expect(credentialRow).toBeHidden()
  })

  test('ノートに管理者を追加・削除できる（最後の管理者は削除不可）', async ({
    page,
    request,
  }) => {
    const note = await createNote(request, uniqueName('Note'))
    await page.goto(`/notes/${note.id}`)

    // 作成者が唯一の管理者のため、削除ボタンは無効
    const adminSection = page.getByRole('heading', { name: /^管理者/ }).locator('../..')
    await expect(
      adminSection.getByRole('button', { name: '最後の管理者は削除できません' }),
    ).toBeDisabled()

    // 2 人目の管理者を追加
    await page
      .getByRole('heading', { name: /^管理者/ })
      .locator('..')
      .getByRole('button', { name: '追加', exact: true })
      .click()
    await adminSection.locator('select').selectOption(E2E_MEMBER_USER.id)
    await adminSection.getByRole('button', { name: '追加', exact: true }).last().click()
    await expect(adminSection.getByText(E2E_MEMBER_USER.name)).toBeVisible()

    // 追加した管理者を削除（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await adminSection
      .getByRole('listitem')
      .filter({ hasText: E2E_MEMBER_USER.name })
      .getByRole('button', { name: '管理者から外す' })
      .click()
    await expect(adminSection.getByText(E2E_MEMBER_USER.name)).toBeHidden()
  })

  test('ノートをアーカイブ・削除できる', async ({ page, request }) => {
    const title = uniqueName('Note')
    const note = await createNote(request, title)
    await page.goto(`/notes/${note.id}`)

    // アーカイブ（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: 'アーカイブ', exact: true }).click()
    await expect(page.getByRole('button', { name: 'アーカイブ解除' })).toBeVisible()

    // 削除（confirm ダイアログを承認）→ 一覧へ戻る
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: '削除', exact: true }).click()
    await expect(page).toHaveURL(/\/notes$/)
  })
})
