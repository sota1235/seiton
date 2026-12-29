import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { OpenAIApiError, fetchAdminApiKeys, fetchProjectApiKeys, fetchProjects } from './openai-fetch'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const fetchMock = vi.fn()

function requestedUrl(call: number): URL {
  return new URL(String(fetchMock.mock.calls[call]![0]))
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchProjects', () => {
  it('after カーソルで最後のページまで読む', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'proj_1', name: 'web' }], has_more: true, last_id: 'proj_1' }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'proj_2', name: null }], has_more: false }))

    expect(await fetchProjects('sk-admin-secret')).toEqual([
      { id: 'proj_1', name: 'web' },
      { id: 'proj_2', name: null },
    ])
    expect(fetchMock.mock.calls[0]![1].headers.authorization).toBe('Bearer sk-admin-secret')
    // 応答しない相手でスキャンが止まらないよう、リクエストに制限時間を付ける
    expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal)
    expect(requestedUrl(0).searchParams.has('after')).toBe(false)
    expect(requestedUrl(1).searchParams.get('after')).toBe('proj_1')
  })

  it('last_id がなければ最後の要素の ID で続ける', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'proj_1' }], has_more: true, last_id: null }))
      .mockResolvedValueOnce(jsonResponse({ data: [], has_more: false }))

    await fetchProjects('sk-admin-secret')
    expect(requestedUrl(1).searchParams.get('after')).toBe('proj_1')
  })

  it('カーソルが進まない場合は、途中までの結果を返さず失敗する', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ data: [{ id: 'proj_1' }], has_more: true, last_id: 'proj_1' }),
    )
    await expect(fetchProjects('sk-admin-secret')).rejects.toThrow('without a new cursor')
  })

  it('エラー応答は status 付きで投げ、キーの値を含めない', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: { type: 'invalid_request_error', message: 'Missing scopes: api.management.read' } }, 403),
    )
    const error = await fetchProjects('sk-admin-secret').catch((err: unknown) => err)
    expect(error).toBeInstanceOf(OpenAIApiError)
    expect((error as OpenAIApiError).status).toBe(403)
    expect((error as OpenAIApiError).message).toContain('api.management.read')
    expect((error as OpenAIApiError).message).not.toContain('sk-admin-secret')
  })

  it('429 / 5xx は Retry-After に従って送り直し、続くようなら失敗する', async () => {
    vi.useFakeTimers()
    try {
      const limited = () => new Response('{}', { status: 429, headers: { 'retry-after': '7' } })
      fetchMock
        .mockResolvedValueOnce(limited())
        .mockResolvedValueOnce(jsonResponse({}, 503))
        .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'proj_1' }], has_more: false }))
      const promise = fetchProjects('sk-admin-secret')
      await vi.advanceTimersByTimeAsync(6_900)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await vi.runAllTimersAsync()
      expect(await promise).toEqual([{ id: 'proj_1', name: null }])

      fetchMock.mockReset().mockImplementation(async () => limited())
      const failing = expect(fetchProjects('sk-admin-secret')).rejects.toMatchObject({ status: 429 })
      await vi.runAllTimersAsync()
      await failing
      expect(fetchMock).toHaveBeenCalledTimes(5)
    } finally {
      vi.useRealTimers()
    }
  })

  it('成功応答でも一覧として読めなければ、0 件とみなさず失敗する', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}))
    await expect(fetchProjects('sk-admin-secret')).rejects.toThrow('unexpected response')
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }))
    await expect(fetchProjects('sk-admin-secret')).rejects.toThrow()
  })
})

describe('fetchProjectApiKeys', () => {
  it('所有者が外れたキーも含めて取得し、応答を正規化する', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [
          {
            id: 'key_1',
            name: 'ci',
            redacted_value: 'sk-proj-********wxyz',
            created_at: 1711471533,
            expires_at: 1714063533,
            last_used_at: null,
            status: 'active',
            owner_project_access: 'inactive',
            owner: { type: 'user', user: { id: 'user_1', name: 'First Last', email: 'user@example.com' } },
          },
          {
            id: 'key_2',
            owner: { type: 'service_account', service_account: { id: 'svc_1', name: 'batch' } },
          },
          { name: 'no-id' },
        ],
        has_more: false,
      }),
    )

    const keys = await fetchProjectApiKeys('sk-admin-secret', 'proj_1')

    expect(requestedUrl(0).pathname).toBe('/v1/organization/projects/proj_1/api_keys')
    expect(requestedUrl(0).searchParams.get('owner_project_access')).toBe('any')
    expect(keys).toEqual([
      {
        keyId: 'key_1',
        name: 'ci',
        hint: 'sk-proj-...wxyz',
        createdAt: new Date(1711471533000),
        expiresAt: new Date(1714063533000),
        lastUsedAt: null,
        ownerType: 'user',
        ownerId: 'user_1',
        ownerName: 'First Last',
        status: 'active',
        ownerProjectAccess: 'inactive',
      },
      {
        keyId: 'key_2',
        name: null,
        hint: null,
        createdAt: null,
        expiresAt: null,
        lastUsedAt: null,
        ownerType: 'service_account',
        ownerId: 'svc_1',
        ownerName: 'batch',
        status: null,
        ownerProjectAccess: null,
      },
    ])
  })
})

describe('fetchAdminApiKeys', () => {
  it('混ざって返るプロジェクトのキーを除き、Admin API Key だけを返す', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [
          { id: 'key_a', name: 'seiton', redacted_value: 'sk-admin...def', owner: { type: 'user', id: 'user_1', name: 'Owner' } },
          { id: 'key_b', name: 'project', redacted_value: 'sk-proj-...abcd' },
        ],
        has_more: false,
      }),
    )

    const keys = await fetchAdminApiKeys('sk-admin-secret')
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatchObject({ keyId: 'key_a', hint: 'sk-admin...def', ownerName: 'Owner' })
  })
})
