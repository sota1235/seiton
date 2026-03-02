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

mocks.insert.mockReturnValue({ values: mocks.insertValues })
mocks.update.mockReturnValue({ set: mocks.updateSet })

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.findFirst, findMany: mocks.findMany },
      identitySubstances: { findFirst: vi.fn() },
      nhiLinks: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
    },
    insert: mocks.insert,
    update: mocks.update,
  },
  organizations: { id: 'id' },
  identityLocations: {},
  identitySubstances: {},
  nhiLinks: {},
  inboxItems: {},
  createAuditLog: mocks.createAuditLog,
  performEnrichment: mocks.performEnrichment,
  EnrichmentError: mocks.EnrichmentError,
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
      admins: [],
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

  it('enrichment: NOT_FOUND の場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)
    mocks.performEnrichment.mockRejectedValue(new mocks.EnrichmentError('Location not found', 'NOT_FOUND'))

    const res = await PATCH(
      makePatchRequest({ enrichment: { serviceName: 'Test', keyType: 'pat' } }),
      mockCtx,
    )

    expect(res.status).toBe(404)
  })

  it('enrichment: 既にリンク済みの場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'loc-1', nhiLinks: [{ substanceId: 'sub-1' }] })
    mocks.performEnrichment.mockRejectedValue(
      new mocks.EnrichmentError('この Location は既に Substance に紐付けられています', 'ALREADY_LINKED'),
    )

    const res = await PATCH(
      makePatchRequest({ enrichment: { serviceName: 'Test', keyType: 'pat' } }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('enrichment: Substance を作成する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.performEnrichment.mockResolvedValue({
      substance: { id: 'new-id', serviceName: 'Test' },
      linkedLocationCount: 1,
      resolvedInboxCount: 1,
    })

    const res = await PATCH(
      makePatchRequest({
        enrichment: { serviceName: 'Test', keyType: 'pat' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.substance.id).toBe('new-id')
    expect(body.linkedCount).toBe(1)
    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        organizationId: 'org-1',
        enrichmentSource: 'web',
        actorType: 'user',
        actorId: 'user-1',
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
