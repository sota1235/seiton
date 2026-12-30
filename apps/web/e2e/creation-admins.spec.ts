import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_MEMBER_USER } from './env'
import { createCredential, createLocation, createServiceFixture, uniqueName, type ServiceFixture } from './helpers'

/**
 * 「Location / Credential はどの経路で作成しても作成者が管理者になる」ことを、
 * UI 上のすべての作成経路について検証する。
 *
 * この不変条件は経路ごとに実装が分かれており（直接作成 / Enrichment）、
 * 実際に Location 詳細からの Credential 登録だけ対応が漏れていたことがある。
 * **作成経路を追加したら必ず CREATION_FLOWS にも追加すること。**
 */

type CreationFlow = {
  name: string
  /**
   * ダイアログから作成し、作成したリソースの詳細画面まで遷移する。
   * 管理者欄の既定値がログイン中のユーザーになっていることもここで確認する
   */
  run: (page: Page, request: APIRequestContext, fixture: ServiceFixture) => Promise<void>
}

/** 作成ダイアログの管理者欄に自分が入っていることを確認する */
async function expectSelfSelectedAsAdmin(page: Page) {
  await expect(page.getByRole('dialog').getByText(E2E_ADMIN_USER.name)).toBeVisible()
}

const CREATION_FLOWS: CreationFlow[] = [
  {
    name: 'Inventory 一覧から Location を追加',
    run: async (page, _request, fixture) => {
      const identifier = uniqueName('loc')

      await page.goto('/inventory')
      await page.getByRole('button', { name: 'Location を追加' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
      await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
      await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
      await expectSelfSelectedAsAdmin(page)
      await dialog.getByRole('button', { name: '追加する' }).click()

      await page.getByPlaceholder('名前か識別子で検索...').fill(identifier)
      await page.getByRole('link', { name: identifier }).click()
    },
  },
  {
    name: 'Inventory 一覧から Credential を追加',
    run: async (page, _request, fixture) => {
      const credentialName = uniqueName('cred')
      await page.goto('/inventory?tab=credentials')
      await page.getByRole('button', { name: 'Credential を追加' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('名前', { exact: true }).fill(credentialName)
      await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
      await dialog.getByLabel('キータイプ').selectOption({ label: fixture.keyTypeName })
      await expectSelfSelectedAsAdmin(page)
      await dialog.getByRole('button', { name: '追加する' }).click()

      await page.getByPlaceholder('名前で検索...').fill(credentialName)
      const row = page.getByRole('row').filter({ hasText: credentialName })
      await expect(row.getByText(fixture.serviceName)).toBeVisible()
      await page.getByRole('link', { name: credentialName }).click()
    },
  },
  {
    name: 'Credential 詳細から Location を手動追加',
    run: async (page, request, fixture) => {
      const credential = await createCredential(request, fixture)
      const identifier = uniqueName('loc')

      await page.goto(`/inventory/credentials/${credential.id}`)
      await page.getByRole('button', { name: 'Location を追加' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('button', { name: '新しい Location' }).click()
      await dialog.getByPlaceholder('例: ghp_****abcd').fill(identifier)
      await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
      await dialog.getByLabel('タイプ').selectOption({ label: fixture.locationTypeName })
      await expectSelfSelectedAsAdmin(page)
      await dialog.getByRole('button', { name: '追加する' }).click()

      // Credential 側にも管理者セクションがあるため、作成した Location の詳細で確認する
      await page.getByRole('link', { name: identifier }).click()
      await expect(page.getByRole('heading', { name: identifier })).toBeVisible()
    },
  },
  {
    name: 'Location 詳細から Credential を登録（Enrichment）',
    run: async (page, request, fixture) => {
      const location = await createLocation(request, fixture, uniqueName('loc'))

      await page.goto(`/inventory/${location.id}`)
      await page.getByRole('button', { name: 'Credential を登録する' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('button', { name: '新しい Credential' }).click()
      await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
      await dialog.getByLabel('キータイプ').selectOption({ label: fixture.keyTypeName })
      await expectSelfSelectedAsAdmin(page)
      await dialog.getByRole('button', { name: '登録する' }).click()

      // Location 側にも管理者セクションがあるため、作成した Credential の詳細で確認する
      await page.getByRole('link', { name: fixture.keyTypeName }).click()
      await expect(page).toHaveURL(/\/inventory\/credentials\//)
    },
  },
]

type CreationEndpoint = {
  name: string
  /** adminUserIds を指定せずに作成し、作成されたリソースの管理者一覧を返す */
  createWithoutAdmins: (
    request: APIRequestContext,
    fixture: ServiceFixture,
  ) => Promise<Array<{ userId: string }>>
}

async function getAdmins(
  request: APIRequestContext,
  detailPath: string,
): Promise<Array<{ userId: string }>> {
  const res = await request.get(detailPath)
  expect(res.status(), `GET ${detailPath} failed: ${await res.text()}`).toBe(200)
  const body = await res.json()
  return body.admins ?? []
}

/**
 * UI は既定値を明示的に送信するため、UI 経由のテストだけでは
 * サーバー側の既定値（adminUserIds 未指定時に作成者を管理者にする）が検証されない。
 * 作成 API を直接叩いて、経路ごとの既定値の抜けを検出する。
 * **作成 API を追加したら必ずここにも追加すること。**
 */
const CREATION_ENDPOINTS: CreationEndpoint[] = [
  {
    name: 'POST /api/inventory/locations',
    createWithoutAdmins: async (request, fixture) => {
      const res = await request.post('/api/inventory/locations', {
        data: {
          identifier: uniqueName('loc'),
          serviceId: fixture.serviceId,
          typeId: fixture.locationTypeId,
        },
      })
      expect(res.status()).toBe(201)
      const { location } = await res.json()
      return getAdmins(request, `/api/inventory/${location.id}`)
    },
  },
  {
    name: 'POST /api/inventory/credentials',
    createWithoutAdmins: async (request, fixture) => {
      const res = await request.post('/api/inventory/credentials', {
        data: { serviceId: fixture.serviceId, keyTypeId: fixture.keyTypeId },
      })
      expect(res.status()).toBe(201)
      const { credential } = await res.json()
      return getAdmins(request, `/api/inventory/credentials/${credential.id}`)
    },
  },
  {
    name: 'POST /api/inventory/credentials/:credentialId/manual-locations',
    createWithoutAdmins: async (request, fixture) => {
      const credential = await createCredential(request, fixture)
      const res = await request.post(
        `/api/inventory/credentials/${credential.id}/manual-locations`,
        {
          data: {
            identifier: uniqueName('loc'),
            serviceId: fixture.serviceId,
            typeId: fixture.locationTypeId,
          },
        },
      )
      expect(res.status()).toBe(201)
      const { location } = await res.json()
      return getAdmins(request, `/api/inventory/${location.id}`)
    },
  },
  {
    name: 'PATCH /api/inventory/:nhiId（Enrichment）',
    createWithoutAdmins: async (request, fixture) => {
      const location = await createLocation(request, fixture, uniqueName('loc'))
      const res = await request.patch(`/api/inventory/${location.id}`, {
        data: {
          enrichment: { serviceId: fixture.serviceId, keyTypeId: fixture.keyTypeId },
        },
      })
      expect(res.status()).toBe(200)
      const { credential } = await res.json()
      return getAdmins(request, `/api/inventory/credentials/${credential.id}`)
    },
  },
  {
    name: 'POST /api/extension/sync/apply（Chrome 拡張の同期）',
    createWithoutAdmins: async (request, fixture) => {
      // @seiton/shared の DEFAULT_EXTENSION_ID（Playwright は同パッケージを実行時に読み込めない）
      const headers = { 'x-seiton-client': 'extension', Origin: 'chrome-extension://ooekohaokclpmkoofgilidblkdekfceb' }
      const externalId = uniqueName('ext')
      const payload = {
        source: 'e2e',
        adapterVersion: 1,
        servicePresetName: fixture.serviceName,
        candidates: [
          { externalId, displayName: externalId, keyTypeName: fixture.keyTypeName, identifierHint: null, configUrl: null },
        ],
      }
      const res = await request.post('/api/extension/sync/apply', {
        headers,
        data: { ...payload, approvedExternalIds: [externalId] },
      })
      expect(res.status()).toBe(200)
      const preview = await request.post('/api/extension/sync/preview', { headers, data: payload })
      const { items } = await preview.json()
      return getAdmins(request, `/api/inventory/credentials/${items[0].existingCredentialId}`)
    },
  },
]

test.describe('作成 API の管理者の既定値', () => {
  for (const endpoint of CREATION_ENDPOINTS) {
    test(`${endpoint.name}: adminUserIds 未指定なら作成者が管理者になる`, async ({ request }) => {
      const fixture = await createServiceFixture(request)

      const admins = await endpoint.createWithoutAdmins(request, fixture)

      expect(admins.map((admin) => admin.userId)).toEqual([E2E_ADMIN_USER.id])
    })
  }
})

test.describe('作成時の管理者', () => {
  for (const flow of CREATION_FLOWS) {
    test(`${flow.name}: 作成者が管理者になる`, async ({ page, request }) => {
      const fixture = await createServiceFixture(request)

      await flow.run(page, request, fixture)

      // 詳細画面は next dev の初回コンパイル + クライアントフェッチを挟むため待ち時間を長めに取る
      await expect(
        page.getByRole('region', { name: '管理者' }).getByText(E2E_ADMIN_USER.email),
      ).toBeVisible({ timeout: 30_000 })
    })
  }

  test('作成時に他のメンバーを管理者に追加できる', async ({ page, request }) => {
    const fixture = await createServiceFixture(request)

    const credentialName = uniqueName('cred')
    await page.goto('/inventory?tab=credentials')
    await page.getByRole('button', { name: 'Credential を追加' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('名前', { exact: true }).fill(credentialName)
    await dialog.getByLabel('サービス').selectOption({ label: fixture.serviceName })
    await dialog.getByLabel('キータイプ').selectOption({ label: fixture.keyTypeName })

    // 既定の自分に加えて、もう 1 人を管理者に指定する
    await expectSelfSelectedAsAdmin(page)
    await dialog.getByPlaceholder('ユーザーを検索...').fill(E2E_MEMBER_USER.name)
    await dialog.getByRole('button', { name: new RegExp(E2E_MEMBER_USER.email) }).click()
    await dialog.getByRole('button', { name: '追加する' }).click()

    await page.getByPlaceholder('名前で検索...').fill(credentialName)
    await page.getByRole('link', { name: credentialName }).click()

    const adminSection = page.getByRole('region', { name: '管理者' })
    await expect(adminSection.getByText(E2E_ADMIN_USER.email)).toBeVisible({ timeout: 30_000 })
    await expect(adminSection.getByText(E2E_MEMBER_USER.email)).toBeVisible()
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
    await page.getByPlaceholder('名前か識別子で検索...').fill(identifier)
    await page.getByRole('link', { name: identifier }).click()

    await expect(
      page.getByRole('region', { name: '管理者' }).getByText(E2E_ADMIN_USER.email),
    ).toBeVisible({ timeout: 30_000 })
  })
})
