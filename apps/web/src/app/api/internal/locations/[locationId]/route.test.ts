import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  resolveSlackMember: vi.fn(),
  locationFindFirst: vi.fn(),
  locationFindMany: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.locationFindFirst, findMany: mocks.locationFindMany },
    },
  },
  identityLocations: {},
}))

vi.mock('@/lib/slack-members', () => ({
  resolveSlackMember: mocks.resolveSlackMember,
}))

import { GET } from './route'

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/locations/loc-1', {
    headers: {
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      'x-slack-user-id': 'U12345',
      ...headers,
    },
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ locationId: 'loc-1' }) }

describe('GET /api/internal/locations/:locationId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveSlackMember.mockResolvedValue({ userId: 'user-1', organizationId: 'org-1' })
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789' }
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
})
