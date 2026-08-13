import { describe, it, expect, vi, beforeEach } from 'vitest'
import { WebApiClient } from './web-api'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const { mockFetchIdToken } = vi.hoisted(() => ({
  mockFetchIdToken: vi.fn(),
}))

vi.mock('google-auth-library', () => ({
  GoogleAuth: function (this: unknown) {
    return {
      getIdTokenClient: () =>
        Promise.resolve({ idTokenProvider: { fetchIdToken: mockFetchIdToken } }),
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

      const result = await client.getLocation('loc-1', 'org-1')

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/locations/loc-1',
        expect.objectContaining({
          headers: expect.objectContaining({
            authorization: 'Bearer test-token',
            'x-organization-id': 'org-1',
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

      await expect(client.getLocation('loc-999', 'org-1')).rejects.toThrow('API request failed: 404')
    })
  })

  describe('IAP 通過用 ID Token', () => {
    it('audience 指定時は Proxy-Authorization ヘッダに ID Token を付与する', async () => {
      mockFetchIdToken.mockResolvedValue('iap-id-token')
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ location: {}, credential: null, unlinkedLocations: [] }),
      })
      const iapClient = new WebApiClient('http://localhost:3000', 'test-token', 'https://web.example.run.app')

      await iapClient.getLocation('loc-1', 'org-1')

      expect(mockFetchIdToken).toHaveBeenCalledWith('https://web.example.run.app')
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/locations/loc-1',
        expect.objectContaining({
          headers: expect.objectContaining({
            // INTERNAL_API_SECRET が Authorization を使っているため、IAP 用トークンは Proxy-Authorization に載せる
            authorization: 'Bearer test-token',
            'proxy-authorization': 'Bearer iap-id-token',
          }),
        }),
      )
    })

    it('audience 未指定時は Proxy-Authorization ヘッダを付与しない', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ location: {}, credential: null, unlinkedLocations: [] }),
      })

      await client.getLocation('loc-1', 'org-1')

      expect(mockFetchIdToken).not.toHaveBeenCalled()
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
        resolvedInboxCount: 1,
      }
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      })

      const result = await client.submitEnrichment(
        {
          locationId: 'loc-1',
          slackUserId: 'U12345',
          credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
        },
        'org-1',
      )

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

      await client.sendDm(
        { inboxItemId: 'inbox-1', locationId: 'loc-1', targetSlackUserId: 'U67890' },
        'org-1',
      )

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/send-dm',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'x-organization-id': 'org-1',
          }),
          body: JSON.stringify({
            inboxItemId: 'inbox-1',
            locationId: 'loc-1',
            targetSlackUserId: 'U67890',
          }),
        }),
      )
    })
  })
})
