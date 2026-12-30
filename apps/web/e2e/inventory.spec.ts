import { expect, test, type APIRequestContext } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER } from './env'
import {
  assignLocationToIntegration,
  createCredential,
  createLocation,
  createNote,
  createServiceFixture,
  createTeam,
  markLocationSeen,
  seedIntegrationOnly,
  uniqueName,
  type ServiceFixture,
} from './helpers'

test.describe('Inventory', () => {
  test('一覧は行のどこを押しても詳細を開き、Location には紐付いた Credential の名前を出す', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const name = uniqueName('cred')
    const identifier = uniqueName('loc')
    const credential = await createCredential(request, fixture, { name })
    const location = await createLocation(request, fixture, identifier)

    await page.goto(`/inventory?tab=credentials&search=${name}`)
    const credentialRow = page.getByRole('row').filter({ hasText: name })
    await expect(credentialRow).toContainText('未紐付け')

    const link = await request.post(`/api/inventory/credentials/${credential.id}/links`, {
      data: { locationId: location.id },
    })
    expect(link.ok()).toBe(true)
    await page.reload()
    await expect(credentialRow).toContainText('1 箇所')
    await credentialRow.getByRole('cell', { name: fixture.keyTypeName }).click()
    await expect(page).toHaveURL(new RegExp(`/inventory/credentials/${credential.id}$`))

    await page.goto(`/inventory?tab=locations&search=${identifier}`)
    const locationRow = page.getByRole('row').filter({ hasText: identifier })
    await locationRow.getByRole('cell', { name, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/inventory/${location.id}$`))
  })

  test('名前が付いていない Credential は一覧で名前未設定と表示される', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    await createCredential(request, fixture)

    await page.goto('/inventory?tab=credentials')
    const row = page.getByRole('row').filter({ hasText: fixture.serviceName })
    await expect(row.getByRole('link', { name: '名前未設定' })).toBeVisible()
  })

  test('Credential の名前を編集すると一覧・詳細に反映され、変更履歴に残る', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const oldName = uniqueName('cred-old')
    const newName = uniqueName('cred-new')
    const credential = await createCredential(request, fixture, { name: oldName })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await expect(page.getByRole('heading', { name: oldName })).toBeVisible()
    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByLabel('名前', { exact: true }).fill(newName)
    await page.getByRole('button', { name: '保存する' }).click()

    await expect(page.getByRole('heading', { name: newName })).toBeVisible()
    // 変更履歴に変更後の名前が記録される
    const history = page.getByTestId('audit-log-row').filter({ hasText: 'Credential を更新' })
    await expect(history).toContainText(`名前: ${newName}`)
    await expect(history).toContainText(E2E_ADMIN_USER.name)
    // 値が変わっていない項目は出さない
    await expect(history).not.toContainText('サービス:')
    // 登録時の記録は、ID ではなく名前で読める
    const created = page.getByTestId('audit-log-row').filter({ hasText: 'Credential を作成' })
    await expect(created).toContainText(`サービス: ${fixture.serviceName}`)
    await expect(created).toContainText(`キータイプ: ${fixture.keyTypeName}`)
    await expect(created).toContainText(`管理者: ${E2E_ADMIN_USER.name}`)

    await page.goto('/inventory?tab=credentials')
    await page.getByPlaceholder('名前で検索...').fill(newName)
    await expect(page.getByRole('link', { name: newName })).toBeVisible()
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
    const credentialName = uniqueName('cred')
    await createCredential(request, fixture, { name: credentialName })
    const location = await createLocation(request, fixture, uniqueName('loc'))

    await page.goto(`/inventory/${location.id}`)
    await expect(page.getByText('まだ Credential が紐付けられていません。')).toBeVisible()

    // 既存の Credential を名前で検索して選択し、紐付ける
    await page.getByRole('button', { name: 'Credential を登録する' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('名前で検索...').fill(credentialName)
    await dialog.getByRole('button', { name: new RegExp(credentialName) }).click()

    await expect(page.getByRole('link', { name: new RegExp(credentialName) })).toBeVisible()
  })

  test('紐付ける Credential をサービスとキータイプで絞り込める', async ({ page, request }) => {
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
    const location = await createLocation(request, otherFixture, uniqueName('loc'))

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: 'Credential を登録する' }).click()
    const dialog = page.getByRole('dialog')
    const candidate = (text: string) => dialog.getByRole('button', { name: new RegExp(text) })
    await expect(candidate(otherServiceCredential)).toBeVisible()
    await expect(dialog.getByLabel('キータイプ')).toBeDisabled()

    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await expect(candidate(otherServiceCredential)).toBeHidden()
    await expect(candidate(name)).toBeVisible()
    await expect(candidate(otherTypeCredential)).toBeVisible()

    await dialog.getByLabel('キータイプ').selectOption({ label: otherTypeName })
    await expect(candidate(name)).toBeHidden()

    // タブを切り替えても絞り込みは保たれる
    await dialog.getByRole('button', { name: '新しい Credential' }).click()
    await dialog.getByRole('button', { name: '既存の Credential' }).click()
    await expect(dialog.getByLabel('キータイプ')).toHaveValue(keyType.id)
    await expect(candidate(name)).toBeHidden()

    await candidate(otherTypeCredential).click()
    await expect(page.getByRole('link', { name: new RegExp(otherTypeCredential) })).toBeVisible()
  })

  test('紐付ける Location をサービスとタイプで絞り込める', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const otherFixture = await createServiceFixture(request)
    const otherTypeName = 'Server'
    const typeRes = await request.post(`/api/settings/services/${fixture.serviceId}/location-types`, {
      data: { name: otherTypeName },
    })
    expect(typeRes.status()).toBe(201)
    const { type } = (await typeRes.json()) as { type: { id: string } }
    const identifier = uniqueName('loc')
    const otherTypeLocation = uniqueName('loc')
    const otherServiceLocation = uniqueName('loc')
    await createLocation(request, fixture, identifier)
    await createLocation(request, fixture, otherTypeLocation, { typeId: type.id })
    await createLocation(request, otherFixture, otherServiceLocation)
    const credential = await createCredential(request, fixture, { name: uniqueName('cred') })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    const candidate = (text: string) => dialog.getByRole('button', { name: new RegExp(text) })
    await expect(candidate(otherServiceLocation)).toBeVisible()

    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await expect(candidate(otherServiceLocation)).toBeHidden()
    await expect(candidate(identifier)).toBeVisible()

    await dialog.getByLabel('タイプ').selectOption({ label: otherTypeName })
    await expect(candidate(identifier)).toBeHidden()
    await candidate(otherTypeLocation).click()

    await expect(page.getByTestId('linked-locations-section').getByText(otherTypeLocation)).toBeVisible()
  })

  test('Location の情報を編集できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const newIdentifier = uniqueName('loc-edited')
    const note = uniqueName('note')

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByLabel('識別子').fill(newIdentifier)
    await page.getByLabel('Note').fill(note)
    await page.getByRole('button', { name: '保存する' }).click()

    // 識別子は見出しと Location 情報、Note は Location 情報と監査履歴に
    // それぞれ表示されるため first で確認する
    await expect(page.getByText(newIdentifier).first()).toBeVisible()
    await expect(page.getByText(note).first()).toBeVisible()
  })

  test('スキャナが検出した Location にも名前を付けられ、名前でも識別子でも検索できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    const name = uniqueName('本番デプロイ用の AWS キー')
    const location = await createLocation(request, fixture, identifier)
    const { integrationId } = await seedIntegrationOnly(uniqueName('int'))
    await assignLocationToIntegration(location.id, integrationId)

    await page.goto(`/inventory/${location.id}`)
    await expect(page.getByRole('heading', { name: identifier })).toBeVisible()
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeDisabled()
    await page.getByRole('button', { name: '編集する' }).click()
    // 次のスキャンで元に戻る項目は編集させない
    await expect(page.getByLabel('識別子')).toBeHidden()
    await page.getByLabel('名前', { exact: true }).fill(name)
    await page.getByRole('button', { name: '保存する' }).click()

    await expect(page.getByRole('heading', { name })).toBeVisible()
    await expect(page.getByRole('definition').filter({ hasText: identifier })).toBeVisible()
    await expect(page.getByTestId('audit-log-row').filter({ hasText: 'Location を更新' })).toContainText(`名前: ${name}`)

    await page.goto('/inventory')
    const search = page.getByPlaceholder('名前か識別子で検索...')
    // 大文字と小文字は区別しない
    for (const keyword of [name, name.toLowerCase(), identifier]) {
      await search.fill(keyword)
      await expect(page.getByRole('row')).toHaveCount(2)
      await expect(page.getByRole('row').filter({ hasText: identifier }).getByRole('link', { name })).toBeVisible()
    }
  })

  test('Location をアーカイブして復元できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: 'アーカイブする' }).click()
    await expect(page.getByText('Location をアーカイブしますか？')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'アーカイブする' }).click()

    // アーカイブ後も詳細ページに留まり、バッジ表示と復元ができる
    await expect(page.getByText('アーカイブ済み', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '復元する' }).click()
    await expect(page.getByRole('button', { name: 'アーカイブする' })).toBeVisible()
  })

  test('Location の編集失敗時は API が返した理由を表示する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const apiReason = 'スキャナが検出した Location で変更できるのは名前だけです'

    // 理由を捨てて一律「重複」と表示すると、ユーザーは原因を特定できない
    await page.route(`**/api/inventory/locations/${location.id}`, (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: apiReason }),
      }),
    )

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByLabel('識別子').fill(uniqueName('loc-edited'))
    await page.getByRole('button', { name: '保存する' }).click()

    await expect(page.getByText(apiReason)).toBeVisible()
  })

  test('Location のアーカイブに失敗した場合はエラーを表示しダイアログを閉じない', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))

    // 失敗を握りつぶすと、ダイアログだけ閉じてユーザーはアーカイブできたと誤解する
    await page.route(`**/api/inventory/locations/${location.id}`, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Internal Server Error' }),
      }),
    )

    await page.goto(`/inventory/${location.id}`)
    await page.getByRole('button', { name: 'アーカイブする' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'アーカイブする' }).click()

    await expect(dialog.getByText('アーカイブに失敗しました', { exact: false })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/inventory/${location.id}$`))
  })

  test('アーカイブ済みの Location は一覧のデフォルト表示から外れ、詳細は閲覧できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    const location = await createLocation(request, fixture, identifier)

    const deleteRes = await request.delete(`/api/inventory/locations/${location.id}`)
    expect(deleteRes.status()).toBe(200)

    // 詳細はアーカイブ済みでも閲覧・復元のために返す（spec-inventory-lifecycle.md §3.1）
    const detailRes = await request.get(`/api/inventory/${location.id}`)
    expect(detailRes.status()).toBe(200)

    // 一覧のデフォルト（稼働中のみ）には出ない
    await page.goto('/inventory')
    await page.getByPlaceholder('名前か識別子で検索...').fill(identifier)
    await expect(page.getByText('Location が見つかりませんでした。')).toBeVisible()
    await expect(page.getByText(identifier)).toBeHidden()

    // アーカイブのみフィルタで表示される
    await page.getByLabel('ステータス').selectOption('archived')
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()
  })

  test('古い絞り込み条件の応答が後から返っても、Location 一覧は最新の条件の結果を表示する', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    const location = await createLocation(request, fixture, identifier)
    const deleteRes = await request.delete(`/api/inventory/locations/${location.id}`)
    expect(deleteRes.status()).toBe(200)

    // 「アーカイブのみ」以外の条件（初期表示・検索のみ）の応答を遅らせ、
    // 最後に出した「アーカイブのみ」の応答より後に届くようにする
    const isLocationList = (url: URL) => url.pathname === '/api/inventory/locations'
    const isStaleCondition = (url: URL) => url.searchParams.get('status') !== 'archived'
    await page.route(isLocationList, async (route) => {
      if (!isStaleCondition(new URL(route.request().url()))) {
        await route.continue()
        return
      }
      const response = await route.fetch()
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      await route.fulfill({ response })
    })
    const lastStaleResponse = page.waitForResponse((res) => {
      const url = new URL(res.url())
      return isLocationList(url) && url.searchParams.get('search') === identifier && isStaleCondition(url)
    })

    await page.goto('/inventory')
    await page.getByPlaceholder('名前か識別子で検索...').fill(identifier)
    await page.getByLabel('ステータス').selectOption('archived')
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()

    // 遅らせた古い条件の応答が届いて描画まで終わった後も、一覧が上書きされていない
    await (await lastStaleResponse).finished()
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()
  })

  test('Credential 一覧の絞り込みは、詳細画面から戻っても再読み込みしても保たれる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const name = uniqueName('cred')
    const credential = await createCredential(request, fixture, { name })
    const archiveRes = await request.delete(`/api/inventory/credentials/${credential.id}`)
    expect(archiveRes.status()).toBe(200)

    const search = page.getByPlaceholder('名前で検索...')
    const status = page.getByLabel('ステータス')
    const link = page.getByRole('link', { name })
    const expectFiltered = async () => {
      await expect(link).toBeVisible()
      await expect(search).toHaveValue(name)
      await expect(status).toHaveValue('archived')
    }

    await page.goto('/inventory?tab=credentials')
    await search.fill(name)
    await status.selectOption('archived')
    await expectFiltered()
    await expect(page).toHaveURL(/tab=credentials&search=.+&status=archived$/)

    // ブラウザの戻る
    await link.click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await page.goBack()
    await expectFiltered()

    // 詳細画面の「Inventory に戻る」
    await link.click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await page.getByRole('link', { name: 'Inventory に戻る' }).click()
    await expectFiltered()

    await page.reload()
    await expectFiltered()

    // サイドバーからは初期表示に戻る
    await page.getByRole('link', { name: 'Inventory', exact: true }).click()
    await expect(page.getByPlaceholder('名前か識別子で検索...')).toHaveValue('')
  })

  test('Location 一覧の絞り込みは、詳細画面から戻っても保たれる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('loc')
    await createLocation(request, fixture, identifier)

    await page.goto('/inventory')
    const search = page.getByPlaceholder('名前か識別子で検索...')
    await search.fill(identifier)
    await page.getByLabel('紐付け状態').selectOption('unlinked')
    await page.getByRole('link', { name: identifier }).click()
    await expect(page.getByRole('link', { name: 'Inventory に戻る' })).toBeVisible()
    await page.goBack()

    await expect(page.getByRole('link', { name: identifier })).toBeVisible()
    await expect(search).toHaveValue(identifier)
    await expect(page.getByLabel('紐付け状態')).toHaveValue('unlinked')
  })

  test('Credential 一覧をサービスのキータイプで絞り込める', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const otherTypeName = 'Access Token'
    const typeRes = await request.post(`/api/settings/services/${fixture.serviceId}/key-types`, {
      data: { name: otherTypeName },
    })
    expect(typeRes.status()).toBe(201)
    const { keyType } = (await typeRes.json()) as { keyType: { id: string } }
    const name = uniqueName('cred')
    const otherName = uniqueName('cred')
    await createCredential(request, fixture, { name })
    await createCredential(request, fixture, { name: otherName, keyTypeId: keyType.id })

    const typeSelect = page.getByLabel('キータイプ', { exact: true })
    const link = page.getByRole('link', { name, exact: true })
    const otherLink = page.getByRole('link', { name: otherName, exact: true })

    // タイプはサービスごとに異なるため、サービスを選ぶまで操作できない
    await page.goto('/inventory?tab=credentials')
    await expect(typeSelect).toBeDisabled()

    const serviceSelect = page.getByLabel('サービス', { exact: true })
    await serviceSelect.selectOption({ label: fixture.serviceName })
    await expect(link).toBeVisible()
    await expect(otherLink).toBeVisible()

    await typeSelect.selectOption({ label: otherTypeName })
    await expect(otherLink).toBeVisible()
    await expect(link).toBeHidden()

    // 詳細画面から戻っても保たれる
    await otherLink.click()
    await page.getByRole('link', { name: 'Inventory に戻る' }).click()
    await expect(typeSelect).toHaveValue(keyType.id)
    await expect(otherLink).toBeVisible()
    await expect(link).toBeHidden()

    // サービスを変えると、前のサービスのタイプは解除される
    await serviceSelect.selectOption('')
    await expect(typeSelect).toHaveValue('')
    await expect(typeSelect).toBeDisabled()
  })

  test('Location 一覧をサービスのタイプで絞り込める', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const otherTypeName = 'Server'
    const typeRes = await request.post(`/api/settings/services/${fixture.serviceId}/location-types`, {
      data: { name: otherTypeName },
    })
    expect(typeRes.status()).toBe(201)
    const { type } = (await typeRes.json()) as { type: { id: string } }
    const identifier = uniqueName('loc')
    const otherIdentifier = uniqueName('loc')
    await createLocation(request, fixture, identifier)
    await createLocation(request, fixture, otherIdentifier, { typeId: type.id })

    await page.goto('/inventory')
    await page.getByLabel('サービス', { exact: true }).selectOption({ label: fixture.serviceName })
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()
    await expect(page.getByRole('link', { name: otherIdentifier })).toBeVisible()

    await page.getByLabel('タイプ', { exact: true }).selectOption({ label: otherTypeName })
    await expect(page.getByRole('link', { name: otherIdentifier })).toBeVisible()
    await expect(page.getByRole('link', { name: identifier })).toBeHidden()

    await page.reload()
    await expect(page.getByLabel('タイプ', { exact: true })).toHaveValue(type.id)
    await expect(page.getByRole('link', { name: otherIdentifier })).toBeVisible()
    await expect(page.getByRole('link', { name: identifier })).toBeHidden()
  })

  test('Credential の情報を編集できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const newPurpose = uniqueName('purpose-edited')

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByPlaceholder('例: CI/CD デプロイ用').fill(newPurpose)
    await page.getByRole('button', { name: '保存する' }).click()

    // 情報セクションと監査履歴の両方に表示されるため first で確認
    await expect(page.getByText(newPurpose).first()).toBeVisible()
  })

  test('Credential の用途とローテーション間隔を空にして保存すると、値が消える', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const purpose = uniqueName('purpose')
    const credential = await createCredential(request, fixture, { purpose, rotationPeriodDays: 90 })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await expect(page.getByText('90日', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '編集する' }).click()
    // 保存後の取り直しが遅くても、開き直したときに保存前の値が入らない
    await page.route(`**/api/inventory/credentials/${credential.id}`, async (route) => {
      if (route.request().method() === 'GET') await new Promise((resolve) => setTimeout(resolve, 500))
      await route.continue()
    })
    await page.getByLabel('用途').fill('')
    await page.getByLabel('ローテーション間隔（日）').fill('')
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByRole('heading', { name: 'Credential を編集' })).toBeHidden()

    // 開き直しても空のまま
    await page.getByRole('button', { name: '編集する' }).click()
    await expect(page.getByLabel('用途')).toHaveValue('')
    await expect(page.getByLabel('ローテーション間隔（日）')).toHaveValue('')
  })

  test('Credential のオーナーチームは、検索の打ちかけでは外れず、未設定を選ぶと外れる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const teamName = uniqueName('team')
    const team = await createTeam(request, teamName)
    const credential = await createCredential(request, fixture, { ownerTeamId: team.id })
    const save = page.getByRole('button', { name: '保存する' })
    const editForm = page.getByRole('heading', { name: 'Credential を編集' })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '編集する' }).click()
    await expect(page.getByText(teamName)).toBeVisible()
    await page.getByLabel('オーナーチーム').fill('打ちかけ')
    await save.click()
    await expect(editForm).toBeHidden()
    await expect(page.getByText(teamName)).toBeVisible()

    await page.getByRole('button', { name: '編集する' }).click()
    await expect(page.getByText(teamName)).toBeVisible()
    await page.getByLabel('オーナーチーム').click()
    await page.getByRole('button', { name: '未設定', exact: true }).click()
    await save.click()
    await expect(editForm).toBeHidden()

    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByLabel('オーナーチーム').click()
    await expect(page.getByRole('button', { name: teamName })).toBeVisible()
    // 選んでいるチームがなければ「未設定」は出ない
    await expect(page.getByRole('button', { name: '未設定', exact: true })).toBeHidden()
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
    await dialog.getByRole('button', { name: '新しい Location' }).click()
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
    await dialog.getByRole('button', { name: '新しい Location' }).click()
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

  test('Credential をメモ付きで廃止予定にし、メモを編集してから取り消せる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)

    // 宣言: メモを入力して廃止予定にする
    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '廃止予定にする' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('メモ（任意）').fill('後継キーへの移行が完了したら失効させる')
    await dialog.getByRole('button', { name: '廃止予定にする' }).click()

    const noteSection = page.getByTestId('planned-action-note')
    await expect(noteSection.getByText('後継キーへの移行が完了したら失効させる')).toBeVisible()

    // メモの編集
    await noteSection.getByRole('button', { name: 'メモを編集' }).click()
    const editDialog = page.getByRole('dialog')
    await editDialog.getByLabel('メモ（任意）').fill('移行完了。今週中に失効させる')
    await editDialog.getByRole('button', { name: '保存する' }).click()
    await expect(noteSection.getByText('移行完了。今週中に失効させる')).toBeVisible()

    // 取り消し: メモが削除される警告を確認してから実行する
    await page.getByRole('button', { name: '廃止予定を取り消す' }).click()
    const cancelDialog = page.getByRole('dialog')
    await expect(cancelDialog.getByText('取り消すと以下のメモは削除されます', { exact: false })).toBeVisible()
    await expect(cancelDialog.getByText('移行完了。今週中に失効させる')).toBeVisible()
    await cancelDialog.getByRole('button', { name: '廃止予定を取り消す' }).click()

    await expect(noteSection).toBeHidden()
    await expect(page.getByText('廃止予定', { exact: true })).toBeHidden()
  })

  test('保存に失敗したときは、理由を表示して入力を残す', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture, { name: uniqueName('cred') })
    await page.route(`**/api/inventory/credentials/${credential.id}`, (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 403, json: { error: '編集する権限がありません' } })
        : route.fallback(),
    )
    const messages: string[] = []
    page.on('dialog', async (dialog) => {
      messages.push(dialog.message())
      await dialog.accept()
    })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '編集する' }).click()
    const newName = uniqueName('renamed')
    await page.getByLabel('名前').fill(newName)
    await page.getByRole('button', { name: '保存する' }).click()

    await expect.poll(() => messages).toEqual(['編集する権限がありません'])
    await expect(page.getByLabel('名前')).toHaveValue(newName)
    await expect(page.getByRole('button', { name: '保存する' })).toBeEnabled()
  })

  test('Location に紐付く Credential を、稼働中のものから並べてすべて表示する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const location = await createLocation(request, fixture, uniqueName('loc'))
    const oldName = uniqueName('old-cred')
    const newName = uniqueName('new-cred')
    const oldCredential = await createCredential(request, fixture, { name: oldName })
    const newCredential = await createCredential(request, fixture, { name: newName })
    for (const { id } of [oldCredential, newCredential]) {
      const res = await request.post(`/api/inventory/credentials/${id}/links`, { data: { locationId: location.id } })
      expect(res.ok()).toBe(true)
    }
    const archiveRes = await request.delete(`/api/inventory/credentials/${oldCredential.id}`)
    expect(archiveRes.ok()).toBe(true)

    await page.goto(`/inventory/${location.id}`)
    const rows = page.getByRole('listitem').filter({ hasText: /(old|new)-cred/ }).filter({ has: page.getByRole('link') })
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText(newName)
    await expect(rows.nth(1)).toContainText(oldName)
    await expect(rows.nth(1).getByText('アーカイブ済み')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Credential を登録する' })).toBeHidden()
  })

  test('Credential をアーカイブして復元できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: 'アーカイブする' }).click()
    await expect(page.getByText('Credential をアーカイブしますか？')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'アーカイブする' }).click()

    // アーカイブ後も詳細ページに留まり、表示ステータスが変わって復元できる
    await expect(page.getByText('アーカイブ済み', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '復元する' }).click()
    await expect(page.getByText('アーカイブ済み', { exact: true })).toBeHidden()
  })

  test('一覧を取得できないときは、空の一覧ではなくエラーを表示し、再読み込みで復帰できる', async ({ page }) => {
    let failing = true
    await page.route('**/api/inventory/credentials?*', (route) =>
      failing ? route.fulfill({ status: 500, json: { error: 'error' } }) : route.fulfill({ json: { items: [], pagination: { page: 1, limit: 50, totalCount: 0, totalPages: 0 } } }),
    )
    await page.goto('/inventory?tab=credentials')
    await expect(page.getByText('読み込みに失敗しました。')).toBeVisible()

    failing = false
    await page.getByRole('button', { name: '再読み込み' }).click()
    await expect(page.getByText('Credential が見つかりませんでした。')).toBeVisible()
    await expect(page.getByText('読み込みに失敗しました。')).toBeHidden()
  })

  test('末尾の文字で API の一覧を絞り込める', async ({ request }) => {
    const fixture = await createServiceFixture(request)
    const target = await createCredential(request, fixture, { identifierHint: 'ab12' })
    await createCredential(request, fixture, { identifierHint: 'cd34' })

    const res = await request.get(`/api/inventory/credentials?serviceId=${fixture.serviceId}&identifierHint=ab12`)
    const body = await res.json()
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([target.id])
    expect(body.hasMore).toBe(false)
  })

  test('候補が件数の上限で切れているときは、検索や絞り込みを案内する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const identifier = uniqueName('loc')
    await createLocation(request, fixture, identifier)
    let hasMore = true
    await page.route('**/api/inventory/locations?*', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), hasMore } })
    })

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(/件まで表示しています。見つからないときは、検索や絞り込みを使ってください。/)).toBeVisible()

    hasMore = false
    await dialog.getByPlaceholder('名前か識別子で検索...').fill(identifier)
    await expect(dialog.getByText(identifier)).toBeVisible()
    await expect(dialog.getByText(/件まで表示しています。/)).toBeHidden()
  })

  for (const { kind, tab, create } of [
    { kind: 'Location', tab: 'locations', create: createLocation },
    {
      kind: 'Credential',
      tab: 'credentials',
      create: (request: APIRequestContext, fixture: ServiceFixture, name: string) =>
        createCredential(request, fixture, { name }),
    },
  ]) {
    test(`${kind} の一覧はページに分かれ、詳細から戻っても同じページを開く`, async ({ page, request }) => {
      const fixture = await createServiceFixture(request)
      const label = uniqueName('paging')
      // 1 ページは 50 件なので、51 件のうち 1 件が 2 ページ目へ回る
      await Promise.all(
        Array.from({ length: 51 }, (_, i) => create(request, fixture, `${label}-${i}`)),
      )
      const links = page.getByRole('link', { name: label })
      const pager = page.getByRole('navigation', { name: 'ページ送り' })

      await page.goto(`/inventory?tab=${tab}&search=${label}`)
      await expect(links).toHaveCount(50)
      await expect(pager).toContainText('1 / 2 ページ（全 51 件）')
      const firstPage = await links.allTextContents()

      await pager.getByRole('button', { name: '次へ' }).click()
      await expect(links).toHaveCount(1)
      await expect(page).toHaveURL(/page=2/)
      const last = (await links.allTextContents())[0]!
      expect(firstPage).not.toContain(last)

      await links.click()
      await expect(page.getByRole('heading', { name: last })).toBeVisible()
      await page.goBack()
      await expect(pager).toContainText('2 / 2 ページ')
      await expect(links).toHaveText([last])

      // 条件を変えたら、2 ページ目がある条件でも 1 ページ目に戻る
      await page.getByLabel('ステータス').selectOption('all')
      await expect(pager).toContainText('1 / 2 ページ')
      await expect(page).not.toHaveURL(/page=/)

      // なくなったページを開いたら、空の一覧ではなく最後のページを出す
      await page.goto(`/inventory?tab=${tab}&search=${label}&page=9`)
      await expect(pager).toContainText('2 / 2 ページ')
      await expect(links).toHaveText([last])
    })
  }

  test('2 ページ目で追加すると、1 ページ目に戻って追加したものを表示する', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    await Promise.all(Array.from({ length: 51 }, () => createLocation(request, fixture, uniqueName('loc'))))
    const identifier = uniqueName('added')

    await page.goto(`/inventory?serviceId=${fixture.serviceId}&page=2`)
    await expect(page.getByRole('navigation', { name: 'ページ送り' })).toContainText('2 / 2 ページ')
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
    await dialog.getByRole('button', { name: '追加する' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()
    await expect(page).not.toHaveURL(/page=/)
  })

  test('Location の一覧は登録の新しい順に並び、再スキャンされても順序が変わらない', async ({ request }) => {
    const fixture = await createServiceFixture(request)
    const older = await createLocation(request, fixture, uniqueName('loc'))
    const newer = await createLocation(request, fixture, uniqueName('loc'))
    await markLocationSeen(older.id)

    const ids = async (query: string) => {
      const res = await request.get(`/api/inventory/locations?serviceId=${fixture.serviceId}&page=1${query}`)
      return (await res.json()).items.map((item: { id: string }) => item.id)
    }
    expect(await ids('')).toEqual([newer.id, older.id])
    // 最終スキャンの順では入れ替わる（再スキャンを再現できていることの確認）
    expect(await ids('&sort=lastSeenAt')).toEqual([older.id, newer.id])
  })

  test('Location の一覧 API は、紐付けの状態で絞り込んだ件数でページを分ける', async ({ request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const [linked, ...unlinked] = await Promise.all(
      Array.from({ length: 4 }, () => createLocation(request, fixture, uniqueName('loc'))),
    )
    const link = await request.post(`/api/inventory/credentials/${credential.id}/links`, { data: { locationId: linked!.id } })
    expect(link.ok(), await link.text()).toBe(true)

    const list = async (query: string) => {
      const res = await request.get(`/api/inventory/locations?serviceId=${fixture.serviceId}&${query}`)
      const body = await res.json()
      return { ids: body.items.map((item: { id: string }) => item.id) as string[], pagination: body.pagination }
    }
    const linkedPage = await list('linkStatus=linked&limit=2')
    expect(linkedPage.ids).toEqual([linked!.id])
    expect(linkedPage.pagination).toEqual({ page: 1, limit: 2, totalCount: 1, totalPages: 1 })

    const first = await list('linkStatus=unlinked&limit=2')
    const second = await list('linkStatus=unlinked&limit=2&page=2')
    expect(first.pagination).toEqual({ page: 1, limit: 2, totalCount: 3, totalPages: 2 })
    expect(first.ids).toHaveLength(2)
    expect([...first.ids, ...second.ids].sort()).toEqual(unlinked.map((l) => l.id).sort())
  })

  test('切り替える前のタブの取得が後から失敗しても、表示中の一覧はエラーにならない', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const name = uniqueName('cred')
    await createCredential(request, fixture, { name })
    let failLocations = () => {}
    const switched = new Promise<void>((resolve) => (failLocations = resolve))
    await page.route('**/api/inventory/locations?*', async (route) => {
      await switched
      await route.fulfill({ status: 500, json: { error: 'error' } })
    })

    await page.goto('/inventory')
    await page.getByRole('button', { name: 'Credential', exact: true }).click()
    await expect(page.getByRole('link', { name })).toBeVisible()
    const failed = page.waitForResponse('**/api/inventory/locations?*')
    failLocations()
    await (await failed).finished()
    // 応答が画面に反映される機会を与えてから、表示が変わっていないことを確かめる
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(page.getByRole('link', { name })).toBeVisible()
    await expect(page.getByText('読み込みに失敗しました。')).toBeHidden()
  })

  test('最終ローテーション日を変えずに保存すると、記録済みの時刻が残り、履歴にも出ない', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const credential = await createCredential(request, fixture)
    const lastRotatedAt = '2026-01-02T03:04:05.000Z'
    const patched = await request.patch(`/api/inventory/credentials/${credential.id}`, { data: { lastRotatedAt } })
    expect(patched.ok()).toBe(true)
    const newName = uniqueName('cred')

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('button', { name: '編集する' }).click()
    await page.getByLabel('名前', { exact: true }).fill(newName)
    await page.getByRole('button', { name: '保存する' }).click()

    const renamed = page.getByTestId('audit-log-row').filter({ hasText: `名前: ${newName}` })
    await expect(renamed).toBeVisible()
    await expect(renamed).not.toContainText('最終ローテーション日')
    const detail = await (await request.get(`/api/inventory/credentials/${credential.id}`)).json()
    expect(detail.credential.lastRotatedAt).toBe(lastRotatedAt)
  })

  test('権限の詳細（permissions.details）は、キーに入った値と上限を超える内容を保存しない', async ({ request }) => {
    const fixture = await createServiceFixture(request)
    const body = (details: unknown) => ({
      serviceId: fixture.serviceId,
      keyTypeId: fixture.keyTypeId,
      permissions: { source: 'scanner', details },
    })
    // 本物の値と間違われないよう、実行時に組み立てる
    const secret = `ghp_${'aB3dE6gH9k'.repeat(4)}`

    const withSecretKey = await request.post('/api/inventory/credentials', { data: body({ [secret]: true }) })
    expect(withSecretKey.status()).toBe(400)
    expect((await withSecretKey.json()).code).toBe('SECRET_DETECTED')

    // 深い入れ子は、500 ではなく上限の案内つきの 400 で断る。文字列で組み立てて送る
    const depth = 5000
    const tooDeep = await request.post('/api/inventory/credentials', {
      headers: { 'content-type': 'application/json' },
      data: JSON.stringify(body('DEEP')).replace('"DEEP"', `${'{"child":'.repeat(depth)}1${'}'.repeat(depth)}`),
    })
    expect(tooDeep.status()).toBe(400)
    expect(await tooDeep.text()).toContain('8 段まで')

    // 更新も同じ検証を通る
    const details = { apiTargets: [{ service: 'maps.googleapis.com', methods: ['GET'] }] }
    const created = await request.post('/api/inventory/credentials', { data: body(details) })
    expect(created.status()).toBe(201)
    const { credential } = await created.json()
    const tooLong = await request.patch(`/api/inventory/credentials/${credential.id}`, {
      data: { permissions: { source: 'scanner', details: { note: 'a'.repeat(10_000) } } },
    })
    expect(tooLong.status()).toBe(400)

    // 断った更新は反映されず、上限に収まる内容はそのまま残る
    const detail = await (await request.get(`/api/inventory/credentials/${credential.id}`)).json()
    expect(detail.credential.permissions).toEqual({ source: 'scanner', details })
  })

  test('Credential の詳細から、既存のノートに紐付けたり、紐付いたノートを作成したりできる', async ({ page, request }) => {
    const credential = await createCredential(request, await createServiceFixture(request))
    const existing = uniqueName('Note')
    await createNote(request, existing)
    const created = uniqueName('Note')

    await page.goto(`/inventory/credentials/${credential.id}`)
    const section = page.getByRole('region', { name: '所属ノート' })
    await expect(section.getByText('まだノートに紐付いていません。')).toBeVisible()

    await section.getByRole('button', { name: 'ノートに紐付け' }).click()
    const picker = page.getByRole('dialog')
    await picker.getByLabel('候補を検索').fill(existing)
    await picker.getByRole('checkbox', { name: existing }).check()
    await picker.getByRole('button', { name: '紐付ける' }).click()
    await expect(section.getByRole('link', { name: existing })).toBeVisible()

    // 紐付け済みのノートは、もう一度選べない
    await section.getByRole('button', { name: 'ノートに紐付け' }).click()
    await picker.getByLabel('候補を検索').fill(existing)
    await expect(picker.getByRole('checkbox', { name: existing })).toBeDisabled()
    await expect(picker.getByText('紐付け済み')).toBeVisible()
    await picker.getByRole('button', { name: 'キャンセル' }).click()

    await section.getByRole('button', { name: 'ノートを作成' }).click()
    const creator = page.getByRole('dialog')
    await creator.getByLabel('タイトル').fill(created)
    await creator.getByRole('button', { name: '作成する' }).click()
    await expect(section.getByRole('link', { name: created })).toBeVisible()
    await expect(section.getByRole('link', { name: existing })).toBeVisible()
  })

  test('所属ノートを取得できないときは、紐付きがないとは表示せず、再読み込みで復帰できる', async ({ page, request }) => {
    const credential = await createCredential(request, await createServiceFixture(request))
    const title = uniqueName('Note')
    const note = await createNote(request, title)
    const attached = await request.post(`/api/notes/${note.id}/credentials`, { data: { credentialIds: [credential.id] } })
    expect(attached.ok()).toBe(true)

    await page.route('**/api/notes?*', (route) => route.fulfill({ status: 500, json: {} }))
    await page.goto(`/inventory/credentials/${credential.id}`)
    const section = page.getByRole('region', { name: '所属ノート' })
    await expect(section.getByText('読み込みに失敗しました。')).toBeVisible()
    await expect(section.getByText('まだノートに紐付いていません。')).toBeHidden()

    await page.unroute('**/api/notes?*')
    await section.getByRole('button', { name: '再読み込み' }).click()
    await expect(section.getByRole('link', { name: title })).toBeVisible()
  })

  test('変更履歴のページで、詳細に出ない古い変更までさかのぼれる', async ({ page, request }) => {
    const credential = await createCredential(request, await createServiceFixture(request))
    // 1 ページは 20 件なので、21 件の編集のうち最初の 1 件は、作成の記録とともに 2 ページ目へ回る
    for (let i = 1; i <= 21; i++) {
      const res = await request.patch(`/api/inventory/credentials/${credential.id}`, { data: { purpose: `用途その${i}。` } })
      expect(res.ok(), await res.text()).toBe(true)
    }

    await page.goto(`/inventory/credentials/${credential.id}`)
    await page.getByRole('link', { name: 'すべての変更履歴を見る' }).click()
    await expect(page.getByRole('heading', { name: '変更履歴' })).toBeVisible()

    const rows = page.getByTestId('audit-log-row')
    const pages = page.getByRole('navigation', { name: 'ページ送り' })
    await expect(rows).toHaveCount(20)
    await expect(rows.first()).toContainText('用途その21。')
    await expect(pages).toContainText('1 / 2 ページ')

    await pages.getByRole('button', { name: '次へ' }).click()
    await expect(rows.first()).toContainText('用途その1。')
    await expect(rows.filter({ hasText: '用途その2。' })).toHaveCount(0)
    await expect(pages.getByRole('button', { name: '次へ' })).toBeDisabled()

    await pages.getByRole('button', { name: '前へ' }).click()
    await expect(rows).toHaveCount(20)
    await page.getByRole('link', { name: 'Credential 詳細に戻る' }).click()
    await expect(page).toHaveURL(new RegExp(`/inventory/credentials/${credential.id}$`))
  })

  for (const kind of ['Credential', 'Location'] as const) {
    test(`${kind} の管理者を追加・削除できる`, async ({ page, request }) => {
      const fixture = await createServiceFixture(request)
      if (kind === 'Credential') {
        const credential = await createCredential(request, fixture)
        await page.goto(`/inventory/credentials/${credential.id}`)
      } else {
        const location = await createLocation(request, fixture, uniqueName('loc'))
        await page.goto(`/inventory/${location.id}`)
      }

      const admins = page.getByRole('region', { name: '管理者', exact: true })
      await admins.getByRole('button', { name: '管理者を追加' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('ユーザー').fill(E2E_MEMBER_USER.email)
      await dialog.getByRole('listitem').filter({ hasText: E2E_MEMBER_USER.email }).click()
      await dialog.getByRole('button', { name: '追加する' }).click()
      await expect(dialog).toBeHidden()
      await expect(admins.getByText(E2E_MEMBER_USER.name)).toBeVisible()

      await admins.getByRole('button', { name: `${E2E_MEMBER_USER.name} を管理者から外す` }).click()
      await expect(admins.getByText(E2E_MEMBER_USER.name)).toBeHidden()
      await expect(admins.getByText(E2E_ADMIN_USER.name)).toBeVisible()

      // ノートと違い、管理者がいない状態にもできる
      await admins.getByRole('button', { name: `${E2E_ADMIN_USER.name} を管理者から外す` }).click()
      await expect(admins.getByText('管理者がいません。')).toBeVisible()
    })
  }

  test('Credential の作成中に、サービスとキータイプを新しく追加して使える', async ({ page }) => {
    const serviceName = uniqueName('Svc')
    const keyTypeName = uniqueName('Key')
    const credentialName = uniqueName('cred')

    await page.goto('/inventory?tab=credentials')
    await page.getByRole('button', { name: 'Credential を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('名前', { exact: true }).fill(credentialName)
    await dialog.getByLabel('サービス').selectOption({ label: '+ 新しいサービスを追加' })
    await dialog.getByPlaceholder('新しいサービス名...').fill(serviceName)
    await dialog.getByRole('button', { name: 'サービスを追加' }).click()
    await expect(dialog.getByLabel('サービス')).toContainText(serviceName)

    // 追加したサービスが選ばれた状態になり、続けてタイプを足せる
    await dialog.getByLabel('キータイプ').selectOption({ label: '+ 新しいキータイプを追加' })
    await dialog.getByPlaceholder('新しいキータイプ名...').fill(keyTypeName)
    await dialog.getByRole('button', { name: 'キータイプを追加' }).click()
    await expect(dialog.getByLabel('キータイプ')).toContainText(keyTypeName)
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByPlaceholder('名前で検索...').fill(credentialName)
    const row = page.getByRole('row').filter({ hasText: credentialName })
    await expect(row).toContainText(serviceName)
    await expect(row).toContainText(keyTypeName)
  })

  test('Location の作成中にタイプを追加でき、同じ名前なら理由を出して入力を残す', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)
    const typeName = uniqueName('Type')
    const identifier = uniqueName('loc')

    await page.goto('/inventory')
    await page.getByRole('button', { name: 'Location を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('タイプ').selectOption({ label: '+ 新しいタイプを追加' })
    const input = dialog.getByPlaceholder('新しいタイプ名...')
    await input.fill(fixture.locationTypeName)
    await dialog.getByRole('button', { name: 'タイプを追加' }).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(input).toHaveValue(fixture.locationTypeName)

    await input.fill(typeName)
    await dialog.getByRole('button', { name: 'タイプを追加' }).click()
    await expect(input).toBeHidden()
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByPlaceholder('名前か識別子で検索...').fill(identifier)
    await expect(page.getByRole('row').filter({ hasText: identifier })).toContainText(typeName)
  })
})
