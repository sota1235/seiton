import { expect, test } from '@playwright/test'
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

  test('Location の作成に失敗するとサーバーのエラーメッセージが表示される', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    // 同じサービス・識別子の Location を先に作っておき、409 を発生させる
    await createLocation(request, fixture, identifier)

    await page.goto('/inventory')
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()

    await expect(dialog.getByText('同じ識別子の location が既に存在します')).toBeVisible()
    // 失敗時は入力を保持したままダイアログを開いておく
    await expect(dialog.getByPlaceholder('例: ghp_****abcd')).toHaveValue(identifier)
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

  test('Location の情報を編集できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const newIdentifier = uniqueName('loc-edited')
    const note = uniqueName('note')

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: '編集' }).click()
    await page.getByLabel('識別子').fill(newIdentifier)
    await page.getByLabel('Note').fill(note)
    await page.getByRole('button', { name: '保存する' }).click()

    // 識別子は見出しと Location 情報、Note は Location 情報と監査履歴に
    // それぞれ表示されるため first で確認する
    await expect(page.getByText(newIdentifier).first()).toBeVisible()
    await expect(page.getByText(note).first()).toBeVisible()
  })

  test('Location を削除できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: '削除', exact: true }).click()
    await expect(page.getByText('Location を削除しますか？')).toBeVisible()
    await page.getByRole('button', { name: '削除する' }).click()

    await expect(page).toHaveURL(/\/inventory$/)
  })

  test('Location の編集失敗時は API が返した理由を表示する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const apiReason = 'スキャナが検出した Location は編集・削除できません'

    // 理由を捨てて一律「重複」と表示すると、ユーザーは原因を特定できない
    await page.route(`**/api/inventory/locations/${location.id}`, (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: apiReason }),
      }),
    )

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: '編集' }).click()
    await page.getByLabel('識別子').fill(uniqueName('loc-edited'))
    await page.getByRole('button', { name: '保存する' }).click()

    await expect(page.getByText(apiReason)).toBeVisible()
  })

  test('Location の削除に失敗した場合はエラーを表示しダイアログを閉じない', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))

    // 失敗を握りつぶすと、ダイアログだけ閉じてユーザーは削除できたと誤解する
    await page.route(`**/api/inventory/locations/${location.id}`, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Internal Server Error' }),
      }),
    )

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: '削除', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '削除する' }).click()

    await expect(dialog.getByText('削除に失敗しました', { exact: false })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/inventory/${location.id}$`))
  })

  test('削除済みの Location の詳細ページは「見つかりません」になる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))

    const deleteRes = await request.delete(`/api/inventory/locations/${location.id}`)
    expect(deleteRes.status()).toBe(200)

    // soft-delete 済みの行を詳細 API が返すと、削除した Location を再度
    // 編集・削除できてしまう
    const detailRes = await request.get(`/api/inventory/${location.id}`)
    expect(detailRes.status()).toBe(404)

    await page.goto(`/inventory/${location.id}`)
    await expect(page.getByText('データが見つかりませんでした。')).toBeVisible()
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

  test('Credential 詳細に最終使用が表示される（記録が無い場合は利用記録なし）', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)

    await page.goto(`/inventory/credentials/${credential.id}`)

    // 手動登録の Credential には使用記録が無いため、断定しない文言で表示される
    // （スキャンで取得できた場合は同じ行に日付が入る）
    await expect(page.getByText('最終使用', { exact: true })).toBeVisible()
    await expect(page.getByText('利用記録なし')).toBeVisible()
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

  test('モバイル幅でも紐付けされた Location の識別子が潰れずに表示される', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    // 折り返しが起きる長さの識別子。以前は識別子だけが縮小可能な要素だったため、
    // break-all と相まって 1 文字ずつ縦に折り返して表示が崩れていた
    const identifier = `${uniqueName('github_repo_secret')}:sota1235/sota1235-mf-daily-report/API_TOKEN`

    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`/inventory/credentials/${credential.id}`)

    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '手動で追加' }).click()
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()

    const link = page.getByRole('link', { name: identifier })
    await expect(link).toBeVisible()

    // 1 文字ずつ折り返すと幅は 1 文字分しかなくなるため、十分な幅があることを確認する
    await expect
      .poll(async () => (await link.boundingBox())?.width ?? 0)
      .toBeGreaterThan(200)
  })

  test('Credential を廃止予定にして取り消せる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '廃止予定にする' }).click()
    await expect(page.getByText('廃止予定', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: '廃止予定を取り消す' }).click()
    await expect(page.getByText('稼働中', { exact: true })).toBeVisible()
  })

  test('Credential をアーカイブして復元できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: 'アーカイブ', exact: true }).click()
    await expect(page.getByText('Credential をアーカイブしますか？')).toBeVisible()
    await page.getByRole('button', { name: 'アーカイブする' }).click()

    // アーカイブ後も詳細ページに留まり、表示ステータスが変わって復元できる
    await expect(page.getByText('アーカイブ', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '復元' }).click()
    await expect(page.getByText('稼働中', { exact: true })).toBeVisible()
  })
})
