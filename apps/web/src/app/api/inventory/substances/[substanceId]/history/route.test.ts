import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identitySubstances: { findFirst: mocks.findFirst },
      auditLogs: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  identitySubstances: {
    id: 'id',
    organizationId: 'organizationId',
  },
  auditLogs: {
    organizationId: 'organizationId',
    resourceType: 'resourceType',
    resourceId: 'resourceId',
    createdAt: 'createdAt',
    before: 'before',
    after: 'after',
  },
  RESOURCE_TYPES: {
    IDENTITY_SUBSTANCE: 'identity_substance',
    NHI_LINK: 'nhi_link',
  },
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string): NextRequest {
  return new Request(url) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ substanceId: 'sub-1' }) }

describe('GET /api/inventory/substances/[substanceId]/history', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('Substance が見つからない場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const res = await GET(
      makeRequest('http://localhost/api/inventory/substances/sub-1/history'),
      mockCtx,
    )
    expect(res.status).toBe(404)
  })

  it('ページネーション付きで履歴を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'sub-1' })
    const substanceLogs = Array.from({ length: 20 }, (_, i) => ({
      id: `log-${i}`,
      action: 'substance.update',
      createdAt: new Date(2024, 0, 25 - i).toISOString(),
    }))
    const linkLogs = Array.from({ length: 5 }, (_, i) => ({
      id: `link-log-${i}`,
      action: 'nhi_link.create',
      createdAt: new Date(2024, 0, 10 - i).toISOString(),
    }))
    mocks.findMany
      .mockResolvedValueOnce(substanceLogs)
      .mockResolvedValueOnce(linkLogs)

    const res = await GET(
      makeRequest('http://localhost/api/inventory/substances/sub-1/history?page=1&limit=10'),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.logs).toHaveLength(10)
    expect(body.pagination).toEqual({
      page: 1,
      limit: 10,
      totalCount: 25,
      totalPages: 3,
    })
  })

  it('デフォルトページサイズで返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'sub-1' })
    mocks.findMany
      .mockResolvedValueOnce([{ id: 'log-1', createdAt: new Date().toISOString() }])
      .mockResolvedValueOnce([])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/substances/sub-1/history'),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.pagination.page).toBe(1)
    expect(body.pagination.limit).toBe(20)
  })
})
