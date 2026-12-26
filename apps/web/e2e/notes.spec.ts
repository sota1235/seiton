import { expect, test } from '@playwright/test'
import { E2E_MEMBER_USER } from './env'
import { createCredential, createNote, createServiceFixture, uniqueName } from './helpers'

test.describe('ノート管理', () => {
  test('ノートを作成し、メモとメタデータを編集できる', async ({ page }) => {
    const title = uniqueName('Note')

    // 作成 → 詳細画面へリダイレクト
    await page.goto('/notes')
    await page.getByRole('button', { name: 'ノートを作成' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('ノートを作成')).toBeVisible()
    await dialog.getByPlaceholder('例: 決済基盤').fill(title)
    await dialog.getByRole('button', { name: '作成する' }).click()
    await expect(page).toHaveURL(/\/notes\/[^/]+$/)
    await expect(page.getByText(title)).toBeVisible()

    // メモ（body）を編集
    const bodySection = page.getByTestId('note-body-section')
    await bodySection.getByRole('button', { name: '編集' }).click()
    await bodySection.getByRole('textbox').fill('E2E テストで書いたメモです。')
    await bodySection.getByRole('button', { name: '保存', exact: true }).click()
    await expect(bodySection.getByText('E2E テストで書いたメモです。')).toBeVisible()

    // メタデータ（カテゴリ）を編集
    // NOTE: 直前の保存による再フェッチと並行して編集を開始するため、
    // 保存でメタデータパネルが再マウントされない（編集状態が破棄されない）ことの検証も兼ねる
    const metadataSection = page.getByTestId('note-metadata-section')
    await metadataSection.getByRole('button', { name: '編集' }).click()
    await metadataSection.getByLabel('カテゴリ').selectOption('system')
    await metadataSection.getByRole('button', { name: '保存', exact: true }).click()
    await expect(metadataSection.getByText('システム')).toBeVisible()
  })

  test('メモを Markdown として描画し、危険な入力を無害化する', async ({ page, request }) => {
    const note = await createNote(request, uniqueName('Note'))
    await page.goto(`/notes/${note.id}`)

    const bodySection = page.getByTestId('note-body-section')
    const markdown = [
      '## 概要',
      '- [Runbook](https://example.com/runbook)',
      '- [危険なリンク](javascript:alert(1))',
      '',
      '<script>alert("xss")</script>',
    ].join('\n')

    await bodySection.getByRole('button', { name: '編集' }).click()
    await bodySection.getByRole('textbox').fill(markdown)

    // 保存前にプレビューで描画結果を確認できる
    await bodySection.getByRole('tab', { name: 'プレビュー' }).click()
    await expect(bodySection.getByRole('heading', { name: '概要' })).toBeVisible()

    // プレビューのまま保存すると以降の検証がプレビュー側にマッチしてしまうため、
    // 編集タブへ戻してから保存し、編集 UI が閉じた（＝保存が成功した）ことを確認する
    await bodySection.getByRole('tab', { name: '編集' }).click()
    await bodySection.getByRole('button', { name: '保存', exact: true }).click()
    await expect(bodySection.getByRole('tab', { name: 'プレビュー' })).toBeHidden()

    // 見出し・リンクが Markdown として描画される
    await expect(bodySection.getByRole('heading', { name: '概要' })).toBeVisible()
    const runbookLink = bodySection.getByRole('link', { name: 'Runbook' })
    await expect(runbookLink).toHaveAttribute('href', 'https://example.com/runbook')
    await expect(runbookLink).toHaveAttribute('rel', 'noopener noreferrer nofollow')

    // javascript: リンクはリンクにならず、文言だけが残る
    await expect(bodySection.getByRole('link', { name: '危険なリンク' })).toBeHidden()
    await expect(bodySection.getByText('危険なリンク')).toBeVisible()

    // 生 HTML は要素にならず、文字列として表示される
    await expect(bodySection.getByText('<script>alert("xss")</script>')).toBeVisible()
    await expect(page.locator('script:not([src])').filter({ hasText: 'alert("xss")' })).toHaveCount(0)
  })

  test('ノートに Credential を紐付け・解除できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    await createCredential(request, fixture)
    const note = await createNote(request, uniqueName('Note'))

    await page.goto(`/notes/${note.id}`)

    // Credentials セクションから追加
    const credentialsSection = page.getByTestId('note-credentials-section')
    await credentialsSection.getByRole('button', { name: '追加', exact: true }).click()
    const picker = page.getByRole('dialog')
    await expect(picker.getByText('Credential を追加')).toBeVisible()
    await picker.getByText(`${fixture.serviceName} / ${fixture.keyTypeName}`).click()
    await picker.getByRole('button', { name: '追加する' }).click()

    const credentialRow = credentialsSection.getByRole('row').filter({ hasText: fixture.serviceName })
    await expect(credentialRow).toBeVisible()

    // ノートから外す（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await credentialRow.getByRole('button', { name: 'ノートから外す' }).click()
    await expect(credentialRow).toBeHidden()
  })

  test('ノートに追加する Credential をサービスとキータイプで絞り込み、まとめて選べる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const otherFixture = await createServiceFixture(request)
    const otherTypeName = 'Access Token'
    const typeRes = await request.post(`/api/settings/services/${fixture.serviceId}/key-types`, {
      data: { name: otherTypeName },
    })
    expect(typeRes.status()).toBe(201)
    const { keyType } = (await typeRes.json()) as { keyType: { id: string } }
    const name = uniqueName('cred')
    const otherTypeCredential = uniqueName('cred')
    const otherServiceCredential = uniqueName('cred')
    await createCredential(request, fixture, { name })
    await createCredential(request, fixture, { name: otherTypeCredential, keyTypeId: keyType.id })
    await createCredential(request, otherFixture, { name: otherServiceCredential })
    const note = await createNote(request, uniqueName('Note'))

    await page.goto(`/notes/${note.id}`)
    const credentialsSection = page.getByTestId('note-credentials-section')
    await credentialsSection.getByRole('button', { name: '追加', exact: true }).click()
    const picker = page.getByRole('dialog')
    const candidate = (text: string) => picker.getByRole('checkbox', { name: new RegExp(text) })
    await expect(candidate(otherServiceCredential)).toBeVisible()
    await expect(picker.getByLabel('キータイプ')).toBeDisabled()

    await picker.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await expect(candidate(otherServiceCredential)).toBeHidden()
    await picker.getByLabel('キータイプ').selectOption({ label: otherTypeName })
    await expect(candidate(name)).toBeHidden()
    await candidate(otherTypeCredential).check()

    // 絞り込みを変えても、選択済みの Credential は選ばれたまま残る
    await picker.getByLabel('サービス').selectOption({ label: otherFixture.serviceName })
    await expect(picker.getByLabel('キータイプ')).toHaveValue('')
    await candidate(otherServiceCredential).check()
    await expect(picker.getByText('2 件選択中')).toBeVisible()
    await picker.getByRole('button', { name: '追加する' }).click()

    await expect(credentialsSection.getByRole('row').filter({ hasText: fixture.serviceName })).toBeVisible()
    await expect(credentialsSection.getByRole('row').filter({ hasText: otherFixture.serviceName })).toBeVisible()
  })

  test('ノートに管理者を追加・削除できる（最後の管理者は削除不可）', async ({
    page,
    request,
  }) => {
    const note = await createNote(request, uniqueName('Note'))
    await page.goto(`/notes/${note.id}`)

    // 作成者が唯一の管理者のため、削除ボタンは無効
    const adminSection = page.getByTestId('note-admins-section')
    await expect(
      adminSection.getByRole('button', { name: '最後の管理者は削除できません' }),
    ).toBeDisabled()

    // 2 人目の管理者を追加
    await adminSection.getByRole('button', { name: '追加', exact: true }).click()
    await adminSection.getByRole('combobox').selectOption(E2E_MEMBER_USER.id)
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
