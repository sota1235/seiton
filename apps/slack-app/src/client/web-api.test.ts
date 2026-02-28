import { describe, it, expect, vi, beforeEach } from 'vitest'
import { WebApiClient } from './web-api'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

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
        substance: null,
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

  describe('submitEnrichment', () => {
    it('正しいリクエストを送信し結果を返す', async () => {
      const mockResponse = {
        substance: { id: 'sub-1', serviceName: 'My Service' },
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
          substance: { serviceName: 'My Service', keyType: 'pat' },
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
      expect(result.substance.id).toBe('sub-1')
    })
  })

  describe('sendDm', () => {
    it('正しいリクエストを送信する', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
      })

      await client.sendDm(
        { inboxItemId: 'inbox-1', targetSlackUserId: 'U67890' },
        'org-1',
      )

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/send-dm',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'x-organization-id': 'org-1',
          }),
        }),
      )
    })
  })

  describe('getInboxItem', () => {
    it('正しいリクエストを送信し結果を返す', async () => {
      const mockResponse = {
        id: 'inbox-1',
        type: 'risk',
        status: 'open',
        severity: 'high',
        title: 'Test',
        description: null,
        location: null,
        risk: null,
        substance: null,
      }
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      })

      const result = await client.getInboxItem('inbox-1', 'org-1')

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/inbox/inbox-1',
        expect.objectContaining({
          headers: expect.objectContaining({
            'x-organization-id': 'org-1',
          }),
        }),
      )
      expect(result.id).toBe('inbox-1')
    })
  })

  describe('resolveInboxItem', () => {
    it('正しいリクエストを送信する', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ item: { id: 'inbox-1', status: 'resolved' } }),
      })

      await client.resolveInboxItem('inbox-1', 'org-1')

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/inbox/inbox-1/resolve',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'x-organization-id': 'org-1',
          }),
        }),
      )
    })
  })

  describe('snoozeInboxItem', () => {
    it('正しいリクエストを送信する', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ item: { id: 'inbox-1', status: 'snoozed' } }),
      })

      await client.snoozeInboxItem('inbox-1', 'org-1')

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/internal/inbox/inbox-1/snooze',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'x-organization-id': 'org-1',
          }),
        }),
      )
    })
  })
})
