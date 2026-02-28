import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  insertValues: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{}]) }),
  insert: vi.fn(),
  updateSet: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([{}]) }) }),
  update: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('new-id'),
}))

mocks.insert.mockReturnValue({ values: mocks.insertValues })
mocks.update.mockReturnValue({ set: mocks.updateSet })

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.findFirst, findMany: mocks.findMany },
      identitySubstances: { findFirst: vi.fn() },
      nhiLinks: { findMany: mocks.findMany },
    },
    insert: mocks.insert,
    update: mocks.update,
  },
  identityLocations: {},
  identitySubstances: {},
  nhiLinks: {},
  inboxItems: {},
  createAuditLog: mocks.createAuditLog,
}))

vi.mock('@paralleldrive/cuid2', () => ({
  createId: mocks.createId,
}))

import { GET, PATCH } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeGetRequest(): NextRequest {
  return new Request('http://localhost/api/inventory/loc-1') as unknown as NextRequest
}

function makePatchRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/inventory/loc-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ nhiId: 'loc-1' }) }

describe('GET /api/inventory/:nhiId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(401)
  })

  it('存在しない Location の場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(404)
  })

  it('Location 詳細を返す', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      integrationType: 'github',
      locationType: 'secret',
      path: 'org/repo',
      rawMetadata: null,
      setterEmail: 'user@example.com',
      firstDetectedAt: '2024-01-01T00:00:00Z',
      lastSeenAt: '2024-01-01T00:00:00Z',
      integration: { displayName: 'GitHub App' },
      nhiLinks: [],
      risks: [
        {
          id: 'risk-1',
          severity: 'high',
          status: 'open',
          detectedAt: '2024-01-01T00:00:00Z',
          resolvedAt: null,
          policy: { name: '過剰権限' },
        },
      ],
    })

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.location.identifier).toBe('ghp_****abcd')
    expect(body.substance).toBe(null)
    expect(body.risks).toHaveLength(1)
    expect(body.risks[0].policyName).toBe('過剰権限')
  })
})

describe('PATCH /api/inventory/:nhiId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await PATCH(
      makePatchRequest({ enrichment: { serviceName: 'Test', keyType: 'pat' } }),
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('不正なリクエストボディの場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'loc-1', nhiLinks: [] })

    const res = await PATCH(makePatchRequest({ invalid: true }), mockCtx)

    expect(res.status).toBe(400)
  })

  it('存在しない Location の場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const res = await PATCH(
      makePatchRequest({ enrichment: { serviceName: 'Test', keyType: 'pat' } }),
      mockCtx,
    )

    expect(res.status).toBe(404)
  })

  it('enrichment: 既にリンク済みの場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      nhiLinks: [{ substanceId: 'sub-1' }],
    })

    const res = await PATCH(
      makePatchRequest({ enrichment: { serviceName: 'Test', keyType: 'pat' } }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('enrichment: Substance を作成し audit_log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
    ])
    const returningMock = vi.fn().mockResolvedValue([{ id: 'new-id', serviceName: 'Test' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })

    const res = await PATCH(
      makePatchRequest({
        enrichment: { serviceName: 'Test', keyType: 'pat' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'enrichment.create',
        resourceType: 'identity_substance',
      }),
    )
  })

  it('metadata: Substance 未紐付けの場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      nhiLinks: [],
    })

    const res = await PATCH(
      makePatchRequest({ metadata: { serviceName: 'Updated' } }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })
})
