import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  resolveSlackMember: vi.fn(),
  servicesFindFirst: vi.fn(),
  performEnrichment: vi.fn(),
  eq: vi.fn((column: unknown, value: unknown) => ({ op: 'eq', column, value })),
  EnrichmentError: class EnrichmentError extends Error {
    code: string
    constructor(message: string, code: string) {
      super(message)
      this.name = 'EnrichmentError'
      this.code = code
    }
  },
}))

vi.mock('drizzle-orm', () => ({
  eq: mocks.eq,
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      services: { findFirst: mocks.servicesFindFirst },
    },
  },
  services: { id: 'id' },
  performEnrichment: mocks.performEnrichment,
  EnrichmentError: mocks.EnrichmentError,
  CredentialServiceError: class CredentialServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'CredentialServiceError'
    }
  },
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'ServiceConfigError'
    }
  },
}))

vi.mock('@/lib/slack-members', () => ({
  resolveSlackMember: mocks.resolveSlackMember,
}))

import { POST } from './route'

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/internal/enrichment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      'x-slack-user-id': 'U12345',
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('POST /api/internal/enrichment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveSlackMember.mockResolvedValue({ userId: 'user-1', organizationId: 'org-1' })
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789' }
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
    mocks.performEnrichment.mockResolvedValue({
      credential: { id: 'sub-1', serviceId: 'svc-1' },
      linkedLocationCount: 2,
    })
    mocks.servicesFindFirst.mockResolvedValue({ id: 'svc-1', name: 'GitHub' })

    const res = await POST(
      makeRequest({
        locationId: 'loc-1',
        additionalLocationIds: ['loc-2'],
        credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.credential.id).toBe('sub-1')
    expect(body.credential.serviceName).toBe('GitHub')
    expect(body.linkedLocationCount).toBe(2)
    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        additionalLocationIds: ['loc-2'],
        enrichmentSource: 'slack',
        // Slack から入力したユーザーが既定の管理者になる
        createdByUserId: 'user-1',
        actor: { actorType: 'slack_user', actorId: 'user-1' },
        // 転送された DM で二重に登録させない
        onlyUnlinked: true,
      }),
    )
  })

  it('NOT_FOUND エラーの場合 404 を返す', async () => {
    mocks.performEnrichment.mockRejectedValue(
      new mocks.EnrichmentError('Location not found', 'NOT_FOUND'),
    )

    const res = await POST(
      makeRequest({
        locationId: 'loc-999',
        credential: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(404)
  })
})
