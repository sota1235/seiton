import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  CloudflareApiError,
  fetchAccountApiTokens,
  fetchSelfTokenId,
  fetchWorkersScripts,
  fetchWorkersScriptSecrets,
} from './cloudflare-fetch'

const fetchMock = vi.fn()

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function successEnvelope(result: unknown, resultInfo?: Record<string, unknown>) {
  return jsonResponse({ success: true, errors: [], result, ...(resultInfo ? { result_info: resultInfo } : {}) })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchAccountApiTokens', () => {
  it('アカウントの API トークンをメタデータ付きで返す', async () => {
    fetchMock.mockResolvedValueOnce(
      successEnvelope(
        [
          {
            id: 'token-1',
            name: 'ci-token',
            status: 'active',
            issued_on: '2026-01-01T00:00:00Z',
            expires_on: '2027-01-01T00:00:00Z',
            last_used_on: '2026-08-01T00:00:00Z',
            policies: [
              { effect: 'allow', permission_groups: [{ id: 'pg-1', name: 'Workers Scripts Read' }] },
            ],
          },
        ],
        { page: 1, per_page: 50, count: 1, total_count: 1 },
      ),
    )

    const tokens = await fetchAccountApiTokens('secret-token', 'account-1')

    expect(tokens).toEqual([
      {
        tokenId: 'token-1',
        name: 'ci-token',
        status: 'active',
        lastUsedAt: new Date('2026-08-01T00:00:00Z'),
        rawMetadata: expect.objectContaining({
          id: 'token-1',
          expiresOn: '2027-01-01T00:00:00Z',
          lastUsedOn: '2026-08-01T00:00:00Z',
          permissionGroups: ['Workers Scripts Read'],
        }),
      },
    ])

    // Bearer 認証ヘッダー付きで正しいエンドポイントを呼ぶ
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(String(url)).toContain('/accounts/account-1/tokens')
    expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer secret-token')
    // 応答しない相手でスキャンが止まらないよう、リクエストに制限時間を付ける
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([[undefined], [null], [''], ['invalid']])('最終使用日時が %s なら null にする', async (lastUsedOn) => {
    fetchMock.mockResolvedValueOnce(successEnvelope([{ id: 'token-1', last_used_on: lastUsedOn }]))
    const [token] = await fetchAccountApiTokens('secret-token', 'account-1')
    expect(token?.lastUsedAt).toBeNull()
  })

  it('total_count に達するまでページングして全件取得する', async () => {
    const page1 = Array.from({ length: 50 }, (_, i) => ({ id: `token-${i}` }))
    const page2 = [{ id: 'token-50' }]
    fetchMock
      .mockResolvedValueOnce(successEnvelope(page1, { page: 1, per_page: 50, count: 50, total_count: 51 }))
      .mockResolvedValueOnce(successEnvelope(page2, { page: 2, per_page: 50, count: 1, total_count: 51 }))

    const tokens = await fetchAccountApiTokens('secret-token', 'account-1')

    expect(tokens).toHaveLength(51)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [secondUrl] = fetchMock.mock.calls[1] as [URL]
    expect(String(secondUrl)).toContain('page=2')
  })

  it('取得に失敗した場合は空配列を返す（スキャン全体は継続する）', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: false, errors: [{ code: 9109, message: 'Unauthorized' }] }, 403))

    const tokens = await fetchAccountApiTokens('secret-token', 'account-1')

    expect(tokens).toEqual([])
  })
})

describe('fetchWorkersScripts', () => {
  it('Workers スクリプト一覧を返す', async () => {
    fetchMock.mockResolvedValueOnce(
      successEnvelope([
        { id: 'my-worker', created_on: '2026-01-01T00:00:00Z', modified_on: '2026-02-01T00:00:00Z' },
        { id: 'another-worker' },
      ]),
    )

    const scripts = await fetchWorkersScripts('secret-token', 'account-1')

    expect(scripts.map((s) => s.scriptName)).toEqual(['my-worker', 'another-worker'])
  })

  it('取得に失敗した場合はエラーを throw する（soft-delete の誤削除を防ぐ）', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: false, errors: [{ message: 'Forbidden' }] }, 403))

    await expect(fetchWorkersScripts('secret-token', 'account-1')).rejects.toThrow(CloudflareApiError)
  })

  it('throw されたエラーは HTTP ステータスコードを持つ', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: false, errors: [{ message: 'Forbidden' }] }, 403))

    const err = await fetchWorkersScripts('secret-token', 'account-1').then(
      () => null,
      (e: unknown) => e as CloudflareApiError,
    )
    expect(err).toBeInstanceOf(CloudflareApiError)
    expect(err?.status).toBe(403)
    expect(err?.message).toContain('Forbidden')
  })
})

describe('fetchWorkersScriptSecrets', () => {
  it('スクリプトのシークレット名一覧を返す（値は含まれない）', async () => {
    fetchMock.mockResolvedValueOnce(
      successEnvelope([
        { name: 'API_KEY', type: 'secret_text' },
        { name: 'DB_PASSWORD', type: 'secret_text' },
      ]),
    )

    const secrets = await fetchWorkersScriptSecrets('secret-token', 'account-1', 'my-worker')

    expect(secrets).toEqual([
      {
        scriptName: 'my-worker',
        secretName: 'API_KEY',
        locationType: 'cloudflare_workers_secret',
        rawMetadata: { name: 'API_KEY', type: 'secret_text', scriptName: 'my-worker' },
      },
      {
        scriptName: 'my-worker',
        secretName: 'DB_PASSWORD',
        locationType: 'cloudflare_workers_secret',
        rawMetadata: { name: 'DB_PASSWORD', type: 'secret_text', scriptName: 'my-worker' },
      },
    ])
    const [url] = fetchMock.mock.calls[0] as [URL]
    expect(String(url)).toContain('/workers/scripts/my-worker/secrets')
  })

  it('取得に失敗した場合はエラーを throw する（スクリプト単位の許容は呼び出し側で行う）', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: false, errors: [] }, 500))

    await expect(fetchWorkersScriptSecrets('secret-token', 'account-1', 'my-worker')).rejects.toThrow(
      CloudflareApiError,
    )
  })
})

describe('fetchSelfTokenId', () => {
  it('アカウントトークンの verify でトークン ID を返す', async () => {
    fetchMock.mockResolvedValueOnce(successEnvelope({ id: 'self-token-id', status: 'active' }))

    await expect(fetchSelfTokenId('secret-token', 'account-1')).resolves.toBe('self-token-id')
    const [url] = fetchMock.mock.calls[0] as [URL]
    expect(String(url)).toContain('/accounts/account-1/tokens/verify')
  })

  it('アカウントトークンの verify に失敗したらユーザートークンの verify にフォールバックする', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ success: false, errors: [] }, 404))
      .mockResolvedValueOnce(successEnvelope({ id: 'user-token-id', status: 'active' }))

    await expect(fetchSelfTokenId('secret-token', 'account-1')).resolves.toBe('user-token-id')
    const [secondUrl] = fetchMock.mock.calls[1] as [URL]
    expect(String(secondUrl)).toContain('/user/tokens/verify')
  })

  it('どちらの verify でも特定できない場合は null を返す（スキャンは継続する）', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ success: false, errors: [] }, 404))
      .mockResolvedValueOnce(jsonResponse({ success: false, errors: [] }, 403))

    await expect(fetchSelfTokenId('secret-token', 'account-1')).resolves.toBeNull()
  })
})
