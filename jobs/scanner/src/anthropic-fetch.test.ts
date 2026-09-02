import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { AnthropicApiError, fetchOrganizationApiKeys, fetchWorkspaceNames } from './anthropic-fetch'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchOrganizationApiKeys', () => {
  it('Admin API のヘッダーを付けて呼び出し、レスポンスを正規化する', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [
          {
            id: 'apikey_01',
            type: 'api_key',
            name: 'ci',
            workspace_id: 'wrkspc_01',
            created_at: '2026-01-01T00:00:00Z',
            created_by: { id: 'user_01', type: 'user' },
            partial_key_hint: 'sk-ant-api03-R2D...igAA',
            status: 'active',
          },
          { id: 'apikey_02', name: null, status: 'archived' },
          { name: 'no-id' },
        ],
        has_more: false,
        first_id: 'apikey_01',
        last_id: 'apikey_02',
      }),
    )

    const keys = await fetchOrganizationApiKeys('sk-ant-admin01-secret')

    expect(keys).toEqual([
      {
        apiKeyId: 'apikey_01',
        name: 'ci',
        partialKeyHint: 'sk-ant-api03-R2D...igAA',
        status: 'active',
        workspaceId: 'wrkspc_01',
        createdAt: '2026-01-01T00:00:00Z',
        createdByUserId: 'user_01',
      },
      {
        apiKeyId: 'apikey_02',
        name: null,
        partialKeyHint: null,
        status: 'archived',
        workspaceId: null,
        createdAt: null,
        createdByUserId: null,
      },
    ])

    const [url, init] = fetchMock.mock.calls[0]! as [URL, RequestInit]
    expect(url.toString()).toBe('https://api.anthropic.com/v1/organizations/api_keys?limit=100')
    const headers = init.headers as Record<string, string>
    expect(headers['x-api-key']).toBe('sk-ant-admin01-secret')
    expect(headers['anthropic-version']).toBe('2023-06-01')
    expect(headers['authorization']).toBeUndefined()
  })

  it('has_more の間は last_id を after_id にしてページングする', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ data: [{ id: 'apikey_01', status: 'active' }], has_more: true, last_id: 'apikey_01' }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: [{ id: 'apikey_02', status: 'inactive' }], has_more: false, last_id: 'apikey_02' }),
      )

    const keys = await fetchOrganizationApiKeys('key')

    expect(keys.map((k) => k.apiKeyId)).toEqual(['apikey_01', 'apikey_02'])
    const secondUrl = fetchMock.mock.calls[1]![0] as URL
    expect(secondUrl.searchParams.get('after_id')).toBe('apikey_01')
  })

  it('エラーレスポンスはステータス付きの AnthropicApiError として throw する（握りつぶさない）', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401),
    )

    await expect(fetchOrganizationApiKeys('key')).rejects.toMatchObject({
      name: 'AnthropicApiError',
      status: 401,
      message: expect.stringContaining('authentication_error: invalid x-api-key'),
    })
  })

  it('JSON でないエラーレスポンスもステータスで throw する', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))

    await expect(fetchOrganizationApiKeys('key')).rejects.toBeInstanceOf(AnthropicApiError)
  })
})

describe('fetchWorkspaceNames', () => {
  it('ID → 名前の Map を返す（アーカイブ済みも含めて取得する）', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [
          { id: 'wrkspc_01', name: 'Production' },
          { id: 'wrkspc_02', name: 'Staging' },
          { id: 'wrkspc_03' },
        ],
        has_more: false,
      }),
    )

    const names = await fetchWorkspaceNames('key')

    expect([...names.entries()]).toEqual([
      ['wrkspc_01', 'Production'],
      ['wrkspc_02', 'Staging'],
    ])
    const url = fetchMock.mock.calls[0]![0] as URL
    expect(url.pathname).toBe('/v1/organizations/workspaces')
    expect(url.searchParams.get('include_archived')).toBe('true')
  })

  it('取得失敗は onFailure を呼んで空の Map を返す（スキャンは継続）', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: { type: 'permission_error' } }, 403))
    const onFailure = vi.fn()

    const names = await fetchWorkspaceNames('key', onFailure)

    expect(names.size).toBe(0)
    expect(onFailure).toHaveBeenCalledTimes(1)
  })
})
