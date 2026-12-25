import { describe, it, expect, vi, beforeEach } from 'vitest'
import { WebApiClient } from './web-api'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const { mockSignJwtRequest, mockGetCredentials } = vi.hoisted(() => ({
  mockSignJwtRequest: vi.fn(),
  mockGetCredentials: vi.fn(),
}))

vi.mock('google-auth-library', () => ({
  GoogleAuth: function (this: unknown) {
    return {
      getClient: () => Promise.resolve({ request: mockSignJwtRequest }),
      getCredentials: mockGetCredentials,
    }
  },
}))

describe('WebApiClient', () => {
  let client: WebApiClient

  beforeEach(() => {
    vi.clearAllMocks()
    client = new WebApiClient('http://localhost:3000', 'test-token')
  })

  describe('getLocation', () => {
    it('正しいリクエストを送信し結果を返す', async () => {
      const mockResponse = {
        location: { id: 'loc-1', identifier: 'ghp_****abcd' },
        credential: null,
        unlinkedLocations: [],
      }
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      })

      const result = await client.getLocation('loc-1')

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/locations/loc-1',
        expect.objectContaining({
          headers: expect.objectContaining({
            authorization: 'Bearer test-token',
          }),
        }),
      )
      expect(result.location.id).toBe('loc-1')
    })

    it('API エラーの場合例外を投げる', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 404,
        text: () => Promise.resolve('Not Found'),
      })

      await expect(client.getLocation('loc-999')).rejects.toThrow('API request failed: 404')
    })
  })

  describe('IAP 通過用 self-signed JWT', () => {
    const setupIapMocks = () => {
      mockGetCredentials.mockResolvedValue({ client_email: 'sa@example.iam.gserviceaccount.com' })
      mockSignJwtRequest.mockResolvedValue({ data: { signedJwt: 'iap-signed-jwt' } })
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ location: {}, credential: null, unlinkedLocations: [] }),
      })
      return new WebApiClient('http://localhost:3000', 'test-token', 'https://web.example.run.app')
    }

    it('audience 指定時は SA の self-signed JWT を Proxy-Authorization ヘッダに付与する', async () => {
      const iapClient = setupIapMocks()

      await iapClient.getLocation('loc-1')

      expect(mockSignJwtRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/sa@example.iam.gserviceaccount.com:signJwt',
          method: 'POST',
        }),
      )
      const signJwtArg = mockSignJwtRequest.mock.calls[0]?.[0] as { data: { payload: string } }
      const payload = JSON.parse(signJwtArg.data.payload) as Record<string, unknown>
      // IAP は aud にリクエストの完全な URL（パス込み）との完全一致を要求する
      expect(payload['aud']).toBe('http://localhost:3000/api/internal/locations/loc-1')
      expect(payload['iss']).toBe('sa@example.iam.gserviceaccount.com')
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/locations/loc-1',
        expect.objectContaining({
          headers: expect.objectContaining({
            // INTERNAL_API_SECRET が Authorization を使っているため、IAP 用トークンは Proxy-Authorization に載せる
            authorization: 'Bearer test-token',
            'proxy-authorization': 'Bearer iap-signed-jwt',
          }),
        }),
      )
    })

    it('同じパスへのリクエストは有効期限内ならキャッシュを再利用し署名し直さない', async () => {
      const iapClient = setupIapMocks()

      await iapClient.getLocation('loc-1')
      await iapClient.getLocation('loc-1')

      expect(mockSignJwtRequest).toHaveBeenCalledTimes(1)
    })

    it('異なるパスへのリクエストはパスごとにトークンを発行する', async () => {
      const iapClient = setupIapMocks()

      await iapClient.getLocation('loc-1')
      await iapClient.getLocation('loc-2')

      expect(mockSignJwtRequest).toHaveBeenCalledTimes(2)
      const auds = mockSignJwtRequest.mock.calls.map(
        (call) => (JSON.parse((call[0] as { data: { payload: string } }).data.payload) as Record<string, unknown>)['aud'],
      )
      expect(auds).toEqual([
        'http://localhost:3000/api/internal/locations/loc-1',
        'http://localhost:3000/api/internal/locations/loc-2',
      ])
    })

    it('audience 未指定時は Proxy-Authorization ヘッダを付与しない', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ location: {}, credential: null, unlinkedLocations: [] }),
      })

      await client.getLocation('loc-1')

      expect(mockSignJwtRequest).not.toHaveBeenCalled()
      const [, requestInit] = mockFetch.mock.calls[0] as [string, RequestInit]
      const headers = requestInit.headers as Record<string, string>
      expect(headers['proxy-authorization']).toBeUndefined()
    })
  })

  describe('submitEnrichment', () => {
    it('正しいリクエストを送信し結果を返す', async () => {
      const mockResponse = {
        credential: { id: 'sub-1', serviceName: 'My Service' },
        linkedLocationCount: 1,
      }
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      })

      const result = await client.submitEnrichment({
        locationId: 'loc-1',
        slackUserId: 'U12345',
        credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
      })

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/enrichment',
        expect.objectContaining({
          method: 'POST',
          body: expect.any(String),
        }),
      )
      expect(result.credential.id).toBe('sub-1')
    })
  })

  describe('sendDm', () => {
    it('正しいリクエストを送信する', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
      })

      await client.sendDm({ locationId: 'loc-1', targetSlackUserId: 'U67890' })

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/send-dm',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            locationId: 'loc-1',
            targetSlackUserId: 'U67890',
          }),
        }),
      )
    })
  })

  describe('getTeams / getCredentialOptions', () => {
    it('それぞれのエンドポイントを呼ぶ', async () => {
      mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ items: [], services: [] }) })

      await client.getTeams()
      await client.getCredentialOptions()

      expect(mockFetch.mock.calls.map((call) => call[0])).toEqual([
        'http://localhost:3000/api/internal/teams',
        'http://localhost:3000/api/internal/credential-options',
      ])
    })
  })

  describe('操作対象の組織', () => {
    it('どのリクエストでも組織を指定しない（web が自身の設定で決める）', async () => {
      mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({}) })

      await client.getLocation('loc-1')
      await client.getTeams()
      await client.getCredentialOptions()
      await client.submitEnrichment({
        locationId: 'loc-1',
        slackUserId: 'U12345',
        credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
      })
      await client.sendDm({ locationId: 'loc-1', targetSlackUserId: 'U67890' })

      expect(mockFetch).toHaveBeenCalledTimes(5)
      for (const [url, init] of mockFetch.mock.calls as Array<[string, { headers: Record<string, string>; body?: string }]>) {
        expect(Object.keys(init.headers).sort()).toEqual(['Content-Type', 'authorization'])
        expect(url).not.toMatch(/organization/i)
        expect(init.body ?? '').not.toMatch(/organization/i)
      }
    })
  })

  describe('リダイレクト', () => {
    it('リダイレクトには従わない（共有シークレットを別の宛先へ送り直さない）', async () => {
      mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ items: [] }) })

      await client.getTeams()

      const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
      expect(init.redirect).toBe('manual')
    })

    it('リダイレクトが返ってきた場合はエラーにする（ログイン画面の HTML を結果として扱わない）', async () => {
      // redirect: 'manual' のとき、fetch は 3xx の応答をそのまま返す
      mockFetch.mockResolvedValue({
        ok: false,
        status: 307,
        text: () => Promise.resolve(''),
        json: () => Promise.reject(new Error('should not be parsed')),
      })

      await expect(client.getTeams()).rejects.toThrow('API request failed: 307')
    })
  })

  describe('パスの組み立て', () => {
    it('Location の ID はパスの 1 区間としてエンコードし、別のエンドポイントを指させない', async () => {
      mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({}) })

      await client.getLocation('../send-dm?x=1#y')

      expect(mockFetch.mock.calls[0]?.[0]).toBe(
        'http://localhost:3000/api/internal/locations/..%2Fsend-dm%3Fx%3D1%23y',
      )
    })
  })
})
