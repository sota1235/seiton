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

    // 詳細画面は next dev の初回コンパイル + クライアントフェッチを挟むため待ち時間を長めに取る
    await expect(
      page.getByRole('region', { name: '管理者' }).getByText(E2E_ADMIN_USER.email),
    ).toBeVisible({ timeout: 30_000 })
  })

  test('ユーザー一覧を取得できなくても作成者が管理者になる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')

    // 管理者候補の取得に失敗しても、管理者不在の Location を作らないことを確認する
    const usersApi = (url: URL) => url.pathname === '/api/users'
    await page.route(usersApi, (route) => route.fulfill({ status: 500, body: '{}' }))

    await page.goto('/inventory')
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    await expect(dialog.getByText('ユーザー一覧の取得に失敗しました', { exact: false })).toBeVisible()
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.unroute(usersApi)
    await page.getByPlaceholder('識別子で検索...').fill(identifier)
    await page.getByRole('link', { name: identifier }).click()

    await expect(
      page.getByRole('region', { name: '管理者' }).getByText(E2E_ADMIN_USER.email),
    ).toBeVisible({ timeout: 30_000 })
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
    // 詳細画面は next dev の初回コンパイル + クライアントフェッチを挟むため待ち時間を長めに取る
    await expect(adminSection.getByText(E2E_ADMIN_USER.email)).toBeVisible({ timeout: 30_000 })
    await expect(adminSection.getByText(E2E_MEMBER_USER.email)).toBeVisible()
  })

  test('Location 詳細から Credential を登録すると作成者が管理者になる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: 'Credential を登録する' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '新規の Credential を作成する' }).click()
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('キータイプ').selectOption({ label: fixture.keyTypeName })
    // 管理者の既定値としてログイン中のユーザーが選択されている
    await expect(dialog.getByText(E2E_ADMIN_USER.name)).toBeVisible()
    await dialog.getByRole('button', { name: '登録する' }).click()

    // Location 側にも管理者セクションがあるため、作成した Credential の詳細で確認する
    await page.getByRole('link', { name: fixture.keyTypeName }).click()
    await expect(page).toHaveURL(/\/inventory\/credentials\//)
    await expect(
      page.getByRole('region', { name: '管理者' }).getByText(E2E_ADMIN_USER.email),
    ).toBeVisible({ timeout: 30_000 })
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

  test('Credential 詳細から Location を手動追加すると作成者が管理者になる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const identifier = uniqueName('loc')

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '手動で追加' }).click()
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    // 管理者の既定値としてログイン中のユーザーが選択されている
    await expect(dialog.getByText(E2E_ADMIN_USER.name)).toBeVisible()
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByRole('link', { name: identifier }).click()
    await expect(
      page.getByRole('region', { name: '管理者' }).getByText(E2E_ADMIN_USER.email),
    ).toBeVisible({ timeout: 30_000 })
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
