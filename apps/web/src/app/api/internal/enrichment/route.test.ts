import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  performEnrichment: vi.fn(),
  EnrichmentError: class EnrichmentError extends Error {
    code: string
    constructor(message: string, code: string) {
      super(message)
      this.name = 'EnrichmentError'
      this.code = code
    }
  },
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      users: { findFirst: mocks.userFindFirst },
    },
  },
  eq: vi.fn(),
  users: {},
  performEnrichment: mocks.performEnrichment,
  EnrichmentError: mocks.EnrichmentError,
}))

vi.mock('@/lib/pubsub', () => ({
  publishEnrichmentCompleted: vi.fn().mockResolvedValue(undefined),
}))

import { POST } from './route'

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/internal/enrichment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: 'Bearer test-secret',
      'x-organization-id': 'org-1',
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('POST /api/internal/enrichment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await POST(
      new Request('http://localhost/api/internal/enrichment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makeRequest({ invalid: true }), mockCtx)

    expect(res.status).toBe(400)
  })

  it('enrichment を実行して結果を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ id: 'user-1' })
    mocks.performEnrichment.mockResolvedValue({
      substance: { id: 'sub-1', serviceName: 'My Service' },
      linkedLocationCount: 2,
      resolvedInboxCount: 1,
    })

    const res = await POST(
      makeRequest({
        locationId: 'loc-1',
        slackUserId: 'U12345',
        substance: { serviceName: 'My Service', keyType: 'pat' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.substance.id).toBe('sub-1')
    expect(body.linkedLocationCount).toBe(2)
    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        enrichmentSource: 'slack',
        actorType: 'slack_user',
        actorId: 'user-1',
      }),
    )
  })

  it('NOT_FOUND エラーの場合 404 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue(null)
    mocks.performEnrichment.mockRejectedValue(
      new mocks.EnrichmentError('Location not found', 'NOT_FOUND'),
    )

    const res = await POST(
      makeRequest({
        locationId: 'loc-999',
        slackUserId: 'U12345',
        substance: { serviceName: 'My Service', keyType: 'pat' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(404)
  })
})
