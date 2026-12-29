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
    await expect(page.getByRole('heading', { name: title })).toBeVisible()

    // メモ（body）を編集
    const bodySection = page.getByTestId('note-body-section')
    await bodySection.getByRole('button', { name: 'メモを編集' }).click()
    await bodySection.getByRole('textbox').fill('E2E テストで書いたメモです。')
    await bodySection.getByRole('button', { name: '保存する' }).click()
    // getByText は編集中の入力欄にも一致するため、編集 UI が閉じた（＝保存が成功した）ことを先に確認する
    await expect(bodySection.getByRole('textbox')).toBeHidden()
    await expect(bodySection.getByText('E2E テストで書いたメモです。')).toBeVisible()

    // ノート情報を編集
    // NOTE: 直前の保存による再フェッチと並行して編集を開始するため、
    // 保存で編集フォームが再マウントされない（編集状態が破棄されない）ことの検証も兼ねる
    const infoSection = page.getByTestId('note-info-section')
    await page.getByRole('button', { name: '編集する' }).click()
    await infoSection.getByLabel('説明').fill('本番の決済')
    await infoSection.getByLabel('カテゴリ').selectOption('system')
    await infoSection.getByRole('button', { name: '保存する' }).click()
    await expect(infoSection.getByText('システム')).toBeVisible()
    await expect(infoSection.getByText('本番の決済')).toBeVisible()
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

    await bodySection.getByRole('button', { name: 'メモを編集' }).click()
    await bodySection.getByRole('textbox').fill(markdown)

    // 保存前にプレビューで描画結果を確認できる
    await bodySection.getByRole('button', { name: 'プレビュー' }).click()
    await expect(bodySection.getByRole('heading', { name: '概要' })).toBeVisible()

    // プレビューのまま保存すると以降の検証がプレビュー側にマッチしてしまうため、
    // 編集タブへ戻してから保存し、編集 UI が閉じた（＝保存が成功した）ことを確認する
    await bodySection.getByRole('button', { name: '入力' }).click()
    await bodySection.getByRole('button', { name: '保存する' }).click()
    await expect(bodySection.getByRole('button', { name: 'プレビュー' })).toBeHidden()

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

  test('メモにキーの値が入っていると保存されず、値を消せばそのまま保存できる', async ({ page, request }) => {
    const note = await createNote(request, uniqueName('Note-Secret'))
    // 本物の値と間違われないよう、実行時に組み立てる
    const secret = `ghp_${'aB3dE6gH9k'.repeat(4)}`
    const messages: string[] = []
    page.on('dialog', async (dialog) => {
      messages.push(dialog.message())
      await dialog.accept()
    })

    await page.goto(`/notes/${note.id}`)
    const bodySection = page.getByTestId('note-body-section')
    await bodySection.getByRole('button', { name: 'メモを編集' }).click()
    const editor = bodySection.getByRole('textbox')
    await editor.fill(`デプロイ用のキー: ${secret}`)
    await bodySection.getByRole('button', { name: '保存する' }).click()

    // 入力は残り、値はメッセージに出ない
    await expect.poll(() => messages).toEqual([expect.stringContaining('キーやトークンの値とみられる文字列')])
    expect(messages[0]).not.toContain(secret)
    await expect(editor).toHaveValue(`デプロイ用のキー: ${secret}`)

    await editor.fill('デプロイ用のキー（末尾 gH9k）')
    await bodySection.getByRole('button', { name: '保存する' }).click()
    await expect(editor).toBeHidden()
    await expect(bodySection.getByText('デプロイ用のキー（末尾 gH9k）')).toBeVisible()
    expect(messages).toHaveLength(1)
  })

  test('ノートに Credential を紐付け・解除できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    await createCredential(request, fixture)
    const note = await createNote(request, uniqueName('Note'))

    await page.goto(`/notes/${note.id}`)

    // Credentials セクションから追加
    const credentialsSection = page.getByTestId('note-credentials-section')
    await credentialsSection.getByRole('button', { name: 'Credential を追加' }).click()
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
    await credentialsSection.getByRole('button', { name: 'Credential を追加' }).click()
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

  test('ノートに管理者を追加・削除できる（最後の管理者は外せない）', async ({
    page,
    request,
  }) => {
    const note = await createNote(request, uniqueName('Note'))
    await page.goto(`/notes/${note.id}`)

    // 作成者が唯一の管理者のため、削除ボタンは無効
    const adminSection = page.getByRole('region', { name: '管理者', exact: true })
    await expect(
      adminSection.getByRole('button', { name: /を管理者から外す$/ }),
    ).toBeDisabled()

    // 2 人目の管理者を追加
    await adminSection.getByRole('button', { name: '管理者を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('ユーザー').fill(E2E_MEMBER_USER.email)
    await dialog.getByRole('listitem').filter({ hasText: E2E_MEMBER_USER.email }).click()
    await dialog.getByRole('button', { name: '追加する' }).click()
    await expect(adminSection.getByText(E2E_MEMBER_USER.name)).toBeVisible()

    // 追加した管理者を削除（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await adminSection
      .getByRole('listitem')
      .filter({ hasText: E2E_MEMBER_USER.name })
      .getByRole('button', { name: /を管理者から外す$/ })
      .click()
    await expect(adminSection.getByText(E2E_MEMBER_USER.name)).toBeHidden()
  })

  test('ノートをアーカイブ・削除できる', async ({ page, request }) => {
    const title = uniqueName('Note')
    const note = await createNote(request, title)
    await page.goto(`/notes/${note.id}`)

    // アーカイブ（confirm ダイアログを承認）
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: 'アーカイブする' }).click()
    await expect(page.getByRole('button', { name: '復元する' })).toBeVisible()

    // 削除（confirm ダイアログを承認）→ 一覧へ戻る
    page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: '削除する' }).click()
    await expect(page).toHaveURL(/\/notes$/)
  })

  test('ノートの Credential は名前を見出しにし、変更履歴も名前で読める', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const name = uniqueName('cred')
    const credential = await createCredential(request, fixture, { name })
    const note = await createNote(request, uniqueName('Note'))
    const added = await request.post(`/api/notes/${note.id}/credentials`, {
      data: { credentialIds: [credential.id] },
    })
    expect(added.ok()).toBe(true)

    let failing = true
    await page.route(`**/api/notes/${note.id}/history?*`, (route) =>
      failing ? route.fulfill({ status: 500, json: { error: 'error' } }) : route.continue(),
    )
    await page.goto(`/notes/${note.id}`)
    const section = page.getByTestId('note-credentials-section')
    await expect(section.getByRole('link', { name })).toBeVisible()
    await expect(section.getByText(`${fixture.serviceName} / ${fixture.keyTypeName}`)).toBeVisible()

    // 履歴を取得できないときは、履歴がないようには見せない
    await expect(page.getByText('読み込みに失敗しました。')).toBeVisible()
    failing = false
    await page.getByRole('button', { name: '再読み込み' }).click()
    await expect(page.getByTestId('audit-log-row').filter({ hasText: 'Credential を追加' })).toContainText(
      `Credential: ${name}`,
    )
  })

  test('古い条件の取得が後から失敗しても、最新の条件の一覧を表示し続ける', async ({ page, request }) => {
    const title = uniqueName('Note')
    await createNote(request, title)
    let failActive = () => {}
    const switched = new Promise<void>((resolve) => (failActive = resolve))
    await page.route('**/api/notes?*status=active*', async (route) => {
      await switched
      await route.fulfill({ status: 500, json: { error: 'error' } })
    })

    // 取得が始まる前に条件を変えると、古い条件の取得そのものが行われない
    const started = page.waitForRequest('**/api/notes?*status=active*')
    await page.goto('/notes')
    await started
    await page.getByLabel('ステータス').selectOption('all')
    await expect(page.getByText(title)).toBeVisible()
    const failed = page.waitForResponse('**/api/notes?*status=active*')
    failActive()
    await (await failed).finished()
    // 応答が画面に反映される機会を与えてから、表示が変わっていないことを確かめる
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(page.getByText(title)).toBeVisible()
    await expect(page.getByText('読み込みに失敗しました。')).toBeHidden()
  })

  test('ノートの検索と絞り込みは URL に残り、詳細から戻っても保たれる', async ({ page, request }) => {
    const title = uniqueName('Note')
    const note = await createNote(request, title)
    const archived = await request.patch(`/api/notes/${note.id}`, { data: { status: 'archived' } })
    expect(archived.ok()).toBe(true)

    await page.goto('/notes')
    await page.getByLabel('ノートを検索').fill(title)
    await expect(page.getByText('条件に合うノートがありません。')).toBeVisible()
    await page.getByLabel('ステータス').selectOption('archived')
    await page.getByRole('link', { name: title }).click()
    await expect(page.getByRole('heading', { name: title })).toBeVisible()

    await page.getByRole('link', { name: 'Notes に戻る' }).click()
    await expect(page).toHaveURL(/[?&]status=archived/)
    await expect(page.getByLabel('ノートを検索')).toHaveValue(title)
    await expect(page.getByLabel('ステータス')).toHaveValue('archived')
    await expect(page.getByRole('link', { name: title })).toBeVisible()

    // サイドバーから開くと、絞り込みのない一覧になる
    await page.getByRole('navigation').getByRole('link', { name: 'Notes', exact: true }).click()
    await expect(page.getByLabel('ノートを検索')).toHaveValue('')
    await expect(page.getByLabel('ステータス')).toHaveValue('')
  })

  test('なくなったページを開くと、最後のページを表示する', async ({ page, request }) => {
    const title = uniqueName('Note')
    await createNote(request, title)

    await page.goto(`/notes?search=${encodeURIComponent(title)}&page=9`)
    await expect(page.getByRole('link', { name: title })).toBeVisible()
    await expect(page).not.toHaveURL(/page=/)
  })

  test('アーカイブしたノートを復元できる', async ({ page, request }) => {
    const title = uniqueName('Note')
    const note = await createNote(request, title)
    const archived = await request.patch(`/api/notes/${note.id}`, { data: { status: 'archived' } })
    expect(archived.ok()).toBe(true)

    await page.goto(`/notes/${note.id}`)
    await page.getByRole('button', { name: '復元する' }).click()
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeVisible()

    // 既定（有効なノート）の一覧に戻る
    await page.goto('/notes')
    await page.getByLabel('ノートを検索').fill(title)
    await expect(page.getByRole('link', { name: title })).toBeVisible()
  })

  test('ノートをカテゴリで絞り込める', async ({ page, request }) => {
    const keyword = uniqueName('Note')
    for (const category of ['audit', 'project']) {
      const res = await request.post('/api/notes', { data: { title: `${keyword}-${category}`, category } })
      expect(res.ok()).toBe(true)
    }

    await page.goto('/notes')
    await page.getByLabel('ノートを検索').fill(keyword)
    await expect(page.getByRole('link', { name: `${keyword}-project` })).toBeVisible()
    await page.getByRole('combobox', { name: 'カテゴリ' }).selectOption({ label: '監査' })
    await expect(page.getByRole('link', { name: `${keyword}-project` })).toBeHidden()
    await expect(page.getByRole('link', { name: `${keyword}-audit` })).toBeVisible()
  })

  test('テンプレートを追加・編集し、ノートの作成に使ってから削除できる', async ({ page }) => {
    const templateName = uniqueName('Template')
    const renamed = `${templateName}-v2`

    await page.goto('/notes')
    await page.getByRole('button', { name: 'テンプレートを管理' }).click()
    const manager = page.getByRole('dialog')
    await manager.getByRole('button', { name: 'テンプレートを追加' }).click()
    await manager.getByLabel('テンプレート名').fill(templateName)
    await manager.getByLabel('本文').fill('## 失効手順')
    await manager.getByRole('button', { name: '保存する' }).click()

    await manager.getByRole('button', { name: `${templateName} を編集` }).click()
    await expect(manager.getByLabel('本文')).toHaveValue('## 失効手順')
    await manager.getByLabel('テンプレート名').fill(renamed)
    await manager.getByLabel('本文').fill('## 失効手順（改訂）')
    await manager.getByRole('button', { name: '保存する' }).click()
    await expect(manager.getByText(renamed, { exact: true })).toBeVisible()
    await manager.getByRole('button', { name: '閉じる' }).click()

    await page.getByRole('button', { name: 'ノートを作成' }).click()
    const creator = page.getByRole('dialog')
    const title = uniqueName('Note')
    const body = creator.getByLabel('メモ', { exact: true })
    await creator.getByLabel('タイトル').fill(title)
    await body.fill('手入力のメモ')

    // 手入力のメモは、確認を取り消せば残る
    page.once('dialog', (d) => d.dismiss())
    await creator.getByLabel('メモのテンプレート').selectOption({ label: renamed })
    await expect(body).toHaveValue('手入力のメモ')
    await expect(creator.getByLabel('メモのテンプレート')).toHaveValue('')

    page.once('dialog', (d) => d.accept())
    await creator.getByLabel('メモのテンプレート').selectOption({ label: renamed })
    await expect(body).toHaveValue('## 失効手順（改訂）')
    await creator.getByRole('button', { name: '作成する' }).click()
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await expect(page.getByRole('heading', { name: '失効手順（改訂）' })).toBeVisible()

    await page.goto('/notes')
    await page.getByRole('button', { name: 'テンプレートを管理' }).click()
    page.once('dialog', (d) => d.accept())
    await manager.getByRole('button', { name: `${renamed} を削除` }).click()
    await expect(manager.getByText(renamed, { exact: true })).toBeHidden()
  })
})
