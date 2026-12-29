import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type DevinServiceUser,
  DevinApiError,
  fetchOrganizationSecrets,
  fetchOrganizations,
  fetchSelfServiceUserId,
  fetchServiceUserApiKeys,
  fetchServiceUsers,
  parseDevinTimestamp,
} from './devin-fetch'

const fetchMock = vi.fn()

function respond(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))
}

function requestUrl(call: number): URL {
  return fetchMock.mock.calls[call]![0] as URL
}

const NOW = new Date('2026-06-01T00:00:00Z')
const seconds = (iso: string) => Date.parse(iso) / 1000

const serviceUser: DevinServiceUser = {
  serviceUserId: 'service-user-1',
  name: 'CI',
  expiresAt: null,
  deletedAt: null,
  roles: [],
}

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('一覧の取得', () => {
  it('Bearer で認証し、end_cursor をたどって全ページを読む', async () => {
    respond({ items: [{ org_id: 'org-1', name: 'A' }], has_next_page: true, end_cursor: 'c1' })
    respond({ items: [{ org_id: 'org-2', name: 'B' }], has_next_page: false })

    expect(await fetchOrganizations('cog_key')).toEqual([
      { organizationId: 'org-1', name: 'A' },
      { organizationId: 'org-2', name: 'B' },
    ])
    expect(requestUrl(0).href).toBe('https://api.devin.ai/v3/enterprise/organizations?first=200')
    expect(requestUrl(1).searchParams.get('after')).toBe('c1')
    expect(fetchMock.mock.calls[0]![1].headers.authorization).toBe('Bearer cog_key')
    // 応答しない相手でスキャンが止まらないよう、リクエストに制限時間を付ける
    expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal)
  })

  it('続きがあるのにカーソルが無い・進まない場合は、途中までの結果を返さず失敗する', async () => {
    respond({ items: [{ org_id: 'org-1' }], has_next_page: true, end_cursor: null })
    await expect(fetchOrganizations('k')).rejects.toThrow('usable cursor')

    respond({ items: [], has_next_page: true, end_cursor: 'c1' })
    respond({ items: [], has_next_page: true, end_cursor: 'c1' })
    await expect(fetchOrganizations('k')).rejects.toThrow('usable cursor')
  })

  it('items の無い 200 レスポンスを 0 件とみなさない', async () => {
    respond({})
    await expect(fetchOrganizations('k')).rejects.toThrow('unexpected response')
  })

  it('エラーは status と detail を持つ', async () => {
    respond({ title: 'Forbidden', status: 403, detail: 'missing permission' }, 403)
    const err = await fetchOrganizations('k').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(DevinApiError)
    expect(err).toMatchObject({ status: 403, message: expect.stringContaining('missing permission') })
  })
})

describe('fetchOrganizationSecrets', () => {
  it('メタデータだけを取り込み、自由記述の note は取り込まない', async () => {
    respond({
      items: [
        {
          secret_id: 'secret-1',
          key: 'DB_PASSWORD',
          note: 'password is hunter2',
          is_sensitive: true,
          created_by: 'user-1',
          created_at: seconds('2026-01-01T00:00:00Z'),
          secret_type: 'key-value',
          access_type: 'org',
        },
        { secret_id: 'secret-2', key: null, secret_type: 'cookie' },
      ],
    })

    const secrets = await fetchOrganizationSecrets('k', 'org-1')

    expect(requestUrl(0).pathname).toBe('/v3/organizations/org-1/secrets')
    expect(secrets.map((s) => s.name)).toEqual(['DB_PASSWORD', null])
    expect(secrets[0]!.rawMetadata).toMatchObject({ secretType: 'key-value', createdAt: '2026-01-01T00:00:00.000Z' })
    expect(JSON.stringify(secrets)).not.toContain('hunter2')
  })
})

describe('fetchSelfServiceUserId', () => {
  it('service user なら ID、Personal Access Token なら null を返す', async () => {
    respond({ principal_type: 'service_user', service_user_id: 'service-user-1' })
    expect(await fetchSelfServiceUserId('k')).toBe('service-user-1')

    respond({ principal_type: 'pat_user', user_id: 'user-1' })
    expect(await fetchSelfServiceUserId('k')).toBeNull()
  })

  it('想定外のレスポンスを「service user ではない」とみなさない', async () => {
    respond({})
    await expect(fetchSelfServiceUserId('k')).rejects.toThrow('unexpected response')
  })
})

describe('fetchServiceUsers', () => {
  it('無効な service user も含めて取得し、ロールを読み取る', async () => {
    respond({
      items: [
        {
          service_user_id: 'service-user-1',
          name: 'CI',
          expires_at: seconds('2026-07-01T00:00:00Z'),
          deleted_at: null,
          role_assignments: [{ org_id: 'org-1', role: { role_name: 'Member' } }, { role: { role_name: 'Admin' } }],
        },
      ],
    })

    expect(await fetchServiceUsers('k')).toEqual([
      {
        serviceUserId: 'service-user-1',
        name: 'CI',
        expiresAt: new Date('2026-07-01T00:00:00Z'),
        deletedAt: null,
        roles: [
          { name: 'Member', organizationId: 'org-1' },
          { name: 'Admin', organizationId: null },
        ],
      },
    ])
    expect(requestUrl(0).searchParams.get('include_inactive')).toBe('true')
  })
})

describe('fetchServiceUserApiKeys', () => {
  const activeKey = {
    api_key_id: 'key-1',
    api_key_name: 'default',
    created_at: seconds('2026-05-01T00:00:00Z'),
    expires_at: seconds('2026-07-01T00:00:00Z'),
    last_used_at: seconds('2026-05-20T00:00:00Z'),
    revoked_at: null,
    is_active: true,
  }

  it.each([
    ['有効', {}, {}, 'active'],
    ['失効済み', { revoked_at: 1, is_active: false }, {}, 'revoked'],
    ['期限切れ', { expires_at: seconds('2026-05-31T00:00:00Z'), is_active: false }, {}, 'expired'],
    ['理由の分からない無効', { is_active: false }, {}, 'inactive'],
    ['service user が削除済み', {}, { deletedAt: NOW }, 'revoked'],
    ['service user が期限切れ', { expires_at: null }, { expiresAt: new Date('2026-05-31T00:00:00Z') }, 'expired'],
  ])('%s のキーの状態を判定する', async (_label, key, user, status) => {
    respond({ items: [{ ...activeKey, ...key }] })
    const [result] = await fetchServiceUserApiKeys('k', { ...serviceUser, ...user }, NOW)
    expect(result!.status).toBe(status)
  })

  it('全状態のキーを取得し、このエンドポイントに無いページングの指定を送らない', async () => {
    respond({ items: [activeKey] })
    const [key] = await fetchServiceUserApiKeys('k', serviceUser, NOW)

    expect(requestUrl(0).pathname).toBe('/v3beta1/enterprise/service-users/service-user-1/api-keys')
    expect(requestUrl(0).search).toBe('?status=all')
    expect(key).toMatchObject({
      expiresAt: new Date('2026-07-01T00:00:00Z'),
      lastUsedAt: new Date('2026-05-20T00:00:00Z'),
    })
  })

  it('続きを読めないときは部分的な一覧を返さない', async () => {
    respond({ items: [activeKey], has_next_page: true, end_cursor: 'c1' })
    await expect(fetchServiceUserApiKeys('k', serviceUser, NOW)).rejects.toThrow('cannot continue paging')
  })
})

describe('parseDevinTimestamp', () => {
  it('秒とミリ秒のどちらでも同じ日時になり、解釈できない値は null', () => {
    const date = new Date('2026-01-01T00:00:00Z')
    expect(parseDevinTimestamp(date.getTime() / 1000)).toEqual(date)
    expect(parseDevinTimestamp(date.getTime())).toEqual(date)
    expect(parseDevinTimestamp(null)).toBeNull()
    expect(parseDevinTimestamp('2026')).toBeNull()
  })
})
