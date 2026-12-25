import { expect, test } from '@playwright/test'
import { E2E_INTERNAL_API_SECRET } from './env'
import {
  createLocation,
  createServiceFixture,
  createTeam,
  seedOtherOrganizationFixture,
  seedOtherOrganizationLocation,
  uniqueName,
} from './helpers'

/**
 * Internal API（slack-app → web）の E2E。
 *
 * slack-app の代わりに、共有シークレットを付けたリクエストを直接送って確かめる。
 * Slack 自体は呼ばない（E2E のサーバーには SLACK_BOT_TOKEN を渡していない）。
 */

const AUTH = { authorization: `Bearer ${E2E_INTERNAL_API_SECRET}` }

// 実在しない ID。認証を通過した場合は 404 か 400 になる
const ENRICHMENT_BODY = {
  locationId: 'does-not-exist',
  slackUserId: 'U0E2ETEST01',
  credential: { serviceId: 'does-not-exist', keyTypeId: 'does-not-exist' },
}
const SEND_DM_BODY = { locationId: 'does-not-exist', targetSlackUserId: 'U0E2ETEST01' }

const ENDPOINTS = [
  { method: 'GET', path: '/api/internal/teams' },
  { method: 'GET', path: '/api/internal/credential-options' },
  { method: 'GET', path: '/api/internal/locations/does-not-exist' },
  { method: 'POST', path: '/api/internal/enrichment', data: ENRICHMENT_BODY },
  { method: 'POST', path: '/api/internal/send-dm', data: SEND_DM_BODY },
] as const

test.describe('Internal API の認証', () => {
  test.describe('セッションも共有シークレットも無い呼び出し', () => {
    // 既定（playwright.config.ts）は認証済みのため、空の storageState で上書きする
    test.use({ storageState: { cookies: [], origins: [] } })

    for (const endpoint of ENDPOINTS) {
      test(`${endpoint.method} ${endpoint.path} は 401 で拒否する`, async ({ request }) => {
        // リダイレクトには従わない。/login へのリダイレクト（307）になっていた場合、
        // slack-app からは一切呼べない状態なので 401 と区別して検出する
        const res = await request.fetch(endpoint.path, {
          method: endpoint.method,
          maxRedirects: 0,
          ...('data' in endpoint ? { data: endpoint.data } : {}),
        })

        expect(res.status()).toBe(401)
        expect(await res.json()).toEqual({ error: 'Unauthorized' })
      })
    }

    test('共有シークレットが違う呼び出しは 401 で拒否する', async ({ request }) => {
      const res = await request.get('/api/internal/teams', {
        headers: { authorization: `Bearer ${E2E_INTERNAL_API_SECRET}x` },
        maxRedirects: 0,
      })

      expect(res.status()).toBe(401)
    })

    test('共有シークレットがあれば、セッションが無くても呼べる', async ({ request }) => {
      // slack-app はセッション Cookie を持たない
      const res = await request.get('/api/internal/teams', { headers: AUTH, maxRedirects: 0 })

      expect(res.status()).toBe(200)
      expect(Array.isArray((await res.json()).items)).toBe(true)
    })
  })

  for (const endpoint of ENDPOINTS) {
    test(`ログイン済みのセッションだけでは ${endpoint.method} ${endpoint.path} を呼べない`, async ({
      request,
    }) => {
      // 管理者としてサインインしていても、共有シークレットが無ければ拒否する
      const res = await request.fetch(endpoint.path, {
        method: endpoint.method,
        maxRedirects: 0,
        ...('data' in endpoint ? { data: endpoint.data } : {}),
      })

      expect(res.status()).toBe(401)
    })
  }
})

test.describe('Internal API が操作する組織', () => {
  // slack-app と同じく、セッションなし・共有シークレットありで呼ぶ。
  // 前提データは認証済みのコンテキスト（playwright.request ではなく既定の request）で作る
  test('設定された組織のチームだけを返し、他の組織のチームは返さない', async ({ request }) => {
    const ownTeamName = uniqueName('SlackTeam')
    await createTeam(request, ownTeamName)
    const other = await seedOtherOrganizationFixture()

    const res = await request.get('/api/internal/teams', { headers: AUTH })

    expect(res.status()).toBe(200)
    const names = ((await res.json()).items as Array<{ name: string }>).map((team) => team.name)
    expect(names).toContain(ownTeamName)
    expect(names).not.toContain(other.teamName)
  })

  test('設定された組織のサービスだけを返し、他の組織のサービスは返さない', async ({ request }) => {
    const fixture = await createServiceFixture(request)
    const other = await seedOtherOrganizationFixture()

    const res = await request.get('/api/internal/credential-options', { headers: AUTH })

    expect(res.status()).toBe(200)
    const names = ((await res.json()).services as Array<{ name: string }>).map((service) => service.name)
    expect(names).toContain(fixture.serviceName)
    expect(names).not.toContain(other.serviceName)
  })

  test('呼び出し側が別の組織を指定しても、その組織のデータは返さない', async ({ request }) => {
    const other = await seedOtherOrganizationFixture()

    const res = await request.get('/api/internal/teams', {
      headers: { ...AUTH, 'x-organization-id': other.organizationId },
    })

    // 以前はこのヘッダで組織を選べた。今は別の組織を名指しした呼び出しを拒否する
    expect(res.status()).toBe(403)
    expect(await res.text()).not.toContain(other.teamName)
  })

  test('他の組織の Location は読めない', async ({ request }) => {
    const other = await seedOtherOrganizationLocation()

    const res = await request.get(`/api/internal/locations/${other.locationId}`, { headers: AUTH })

    expect(res.status()).toBe(404)
    expect(await res.text()).not.toContain(other.identifier)
  })

  test('他の組織の Location には回答を登録できない', async ({ request }) => {
    const fixture = await createServiceFixture(request)
    const other = await seedOtherOrganizationLocation()

    const res = await request.post('/api/internal/enrichment', {
      headers: AUTH,
      data: {
        locationId: other.locationId,
        slackUserId: 'U0E2ETEST01',
        credential: { serviceId: fixture.serviceId, keyTypeId: fixture.keyTypeId },
      },
    })

    expect(res.status()).toBe(404)
  })

  test('他の組織の Location を DM の対象にできない', async ({ request }) => {
    const other = await seedOtherOrganizationLocation()

    const res = await request.post('/api/internal/send-dm', {
      headers: AUTH,
      data: { locationId: other.locationId, targetSlackUserId: 'U0E2ETEST01' },
    })

    // Location を引けた時点で Slack を呼ぶため、404 は Slack に何も送っていないことも示す
    expect(res.status()).toBe(404)
  })
})

test.describe('Slack からの回答（enrichment）', () => {
  test('回答した内容で Credential が登録され、Location と紐付いて表示される', async ({
    page,
    request,
  }) => {
    const fixture = await createServiceFixture(request)
    const identifier = uniqueName('SLACK_ANSWERED_KEY')
    const location = await createLocation(request, fixture, identifier)
    const purpose = uniqueName('Slack から回答した用途')

    // slack-app が Location の内容を表示するための取得
    const detail = await request.get(`/api/internal/locations/${location.id}`, { headers: AUTH })
    expect(detail.status()).toBe(200)
    expect((await detail.json()).location).toMatchObject({
      id: location.id,
      identifier,
      serviceName: fixture.serviceName,
    })

    // モーダルの送信に相当する呼び出し
    const res = await request.post('/api/internal/enrichment', {
      headers: AUTH,
      data: {
        locationId: location.id,
        slackUserId: 'U0E2ETEST01',
        credential: { serviceId: fixture.serviceId, keyTypeId: fixture.keyTypeId, purpose },
      },
    })

    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.credential.serviceName).toBe(fixture.serviceName)
    expect(body.linkedLocationCount).toBe(1)

    // 画面: 登録された Credential に、回答した用途と対象の Location が表示される
    await page.goto(`/inventory/credentials/${body.credential.id}`)
    await expect(page.getByText(purpose).first()).toBeVisible()
    await expect(page.getByRole('link', { name: identifier })).toBeVisible()
  })
})

test.describe('DM の転送先', () => {
  for (const [label, target] of [
    ['チャンネル名', '#general'],
    ['パブリックチャンネルの ID', 'C012ABCDEF'],
    ['プライベートチャンネルの ID', 'G012ABCDEF'],
  ] as const) {
    test(`${label}（${target}）は宛先にできない`, async ({ request }) => {
      const fixture = await createServiceFixture(request)
      const location = await createLocation(request, fixture, uniqueName('DM_TARGET_KEY'))

      const res = await request.post('/api/internal/send-dm', {
        headers: AUTH,
        data: { locationId: location.id, targetSlackUserId: target },
      })

      // 実在する Location でも、宛先がユーザー ID でなければ Slack を呼ぶ前に拒否する
      expect(res.status()).toBe(400)
    })
  }
})
