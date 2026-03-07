import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '@seiton/db'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  RESOURCE_TYPES: {
    IDENTITY_CREDENTIAL: 'identity_credential',
    IDENTITY_LOCATION: 'identity_location',
    NHI_LINK: 'nhi_link',
  } as const,
  AUDIT_ACTIONS: {
    CREDENTIAL_CREATE: 'credential.create',
    CREDENTIAL_UPDATE: 'credential.update',
    CREDENTIAL_REVOKE: 'credential.revoke',
    ENRICHMENT_CREATE: 'enrichment.create',
    NHI_LINK_CREATE: 'nhi_link.create',
    RISK_DETECT: 'risk.detect',
    RISK_RESOLVE: 'risk.resolve',
  } as const,
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.findFirst },
      nhiLinks: { findMany: mocks.findMany },
      auditLogs: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  identityLocations: {},
  auditLogs: {
    organizationId: 'organizationId',
    resourceType: 'resourceType',
    resourceId: 'resourceId',
    createdAt: 'createdAt',
  },
  nhiLinks: {},
  RESOURCE_TYPES: mocks.RESOURCE_TYPES,
  AUDIT_ACTIONS: mocks.AUDIT_ACTIONS,
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/inventory/loc-1/history') as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ nhiId: 'loc-1' }) }

describe('GET /api/inventory/:nhiId/history', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
  })

  it('存在しない Location の場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(404)
  })

  it('履歴一覧を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'loc-1' })
    // nhiLinks.findMany → credentialIds
    // auditLogs.findMany (location logs) → []
    // auditLogs.findMany (credential logs) → [log]
    mocks.findMany
      .mockResolvedValueOnce([{ credentialId: 'sub-1' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'log-1',
          action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
          resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
          resourceId: 'sub-1',
          createdAt: '2024-01-01T00:00:00Z',
        },
      ])

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.logs).toHaveLength(1)
    expect(body.logs[0].action).toBe(AUDIT_ACTIONS.ENRICHMENT_CREATE)
    expect(body.hasMore).toBe(false)
    expect(body.pagination).toEqual({
      page: 1,
      limit: 20,
      totalCount: 1,
      totalPages: 1,
    })
  })
})
