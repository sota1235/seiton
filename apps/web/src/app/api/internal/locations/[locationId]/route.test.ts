import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  locationFindFirst: vi.fn(),
  locationFindMany: vi.fn(),
}))

// 絞り込み条件を「どの列をどの値で絞ったか」として検査できる形にする
vi.mock('drizzle-orm', () => ({
  and: (...conditions: unknown[]) => ({ op: 'and', conditions }),
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
  isNull: (column: unknown) => ({ op: 'isNull', column }),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.locationFindFirst, findMany: mocks.locationFindMany },
    },
  },
  identityLocations: {
    id: 'id',
    organizationId: 'organizationId',
    identifier: 'identifier',
    archivedAt: 'archivedAt',
  },
}))

import { GET } from './route'

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/locations/loc-1', {
    headers: {
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      ...headers,
    },
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ locationId: 'loc-1' }) }

describe('GET /api/internal/locations/:locationId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = {
      ...originalEnv,
      INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789',
      // Internal API が操作する組織は、リクエストではなくサーバー側の設定で決まる
      SLACK_ORGANIZATION_ID: 'org-1',
    }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await GET(
      new Request('http://localhost/api/internal/locations/loc-1') as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('Location が見つからない場合 404 を返す', async () => {
    mocks.locationFindFirst.mockResolvedValue(undefined)

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(404)
  })

  it('Location 詳細と未リンク Location リストを返す', async () => {
    mocks.locationFindFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      service: { id: 'lsvc-gh', name: 'GitHub' },
      type: { id: 'ltype-1', name: 'Repository Secret' },
      path: 'org/repo',
      setterEmail: 'user@example.com',
      integration: { displayName: 'GitHub App' },
      nhiLinks: [],
    })
    mocks.locationFindMany.mockResolvedValue([
      {
        id: 'loc-2',
        identifier: 'ghp_****abcd',
        service: { id: 'lsvc-gh', name: 'GitHub' },
        path: 'org/repo2',
        nhiLinks: [],
        integration: { displayName: 'GitHub App' },
      },
    ])

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.location.identifier).toBe('ghp_****abcd')
    expect(body.location.serviceName).toBe('GitHub')
    expect(body.location.typeName).toBe('Repository Secret')
    expect(body.credential).toBe(null)
    expect(body.unlinkedLocations).toHaveLength(1)
    expect(body.unlinkedLocations[0].id).toBe('loc-2')
  })

  it('別の組織を指定した呼び出しは 403 で拒否し、Location を検索しない', async () => {
    const res = await GET(makeRequest({ 'x-organization-id': 'org-victim' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.locationFindFirst).not.toHaveBeenCalled()
    expect(mocks.locationFindMany).not.toHaveBeenCalled()
  })

  it('Location も同じ識別子の Location も、サーバー側で設定された組織で絞り込んで検索する', async () => {
    mocks.locationFindFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'STRIPE_KEY',
      service: { id: 'lsvc-gh', name: 'GitHub' },
      type: { id: 'ltype-1', name: 'Repository Secret' },
      path: 'org/repo',
      setterEmail: null,
      integration: null,
      nhiLinks: [],
    })
    mocks.locationFindMany.mockResolvedValue([])

    await GET(makeRequest(), mockCtx)

    const byOrganization = { op: 'eq', column: 'organizationId', value: 'org-1' }
    expect(mocks.locationFindFirst.mock.calls[0]?.[0]?.where).toEqual({
      op: 'and',
      conditions: [{ op: 'eq', column: 'id', value: 'loc-1' }, byOrganization],
    })
    // 同じ名前のシークレットは他の組織にもありうる。組織で絞らないと他組織の Location が候補に混ざる
    expect(mocks.locationFindMany.mock.calls[0]?.[0]?.where).toEqual({
      op: 'and',
      conditions: [
        byOrganization,
        { op: 'eq', column: 'identifier', value: 'STRIPE_KEY' },
        { op: 'isNull', column: 'archivedAt' },
      ],
    })
  })
})
