import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
  createManualLocation: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
    },
  },
  organizations: { id: 'id' },
  identityLocations: {
    organizationId: 'organizationId',
    deletedAt: 'deletedAt',
    integrationType: 'integrationType',
    identifier: 'identifier',
    lastSeenAt: 'lastSeenAt',
    firstDetectedAt: 'firstDetectedAt',
  },
  createManualLocation: mocks.createManualLocation,
}))

import { GET, POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string, options?: RequestInit): NextRequest {
  return new Request(url, options) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('GET /api/inventory/locations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findMany.mockResolvedValue([])
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest('http://localhost/api/inventory/locations'), mockCtx)

    expect(res.status).toBe(401)
  })

  it('空の一覧を返す', async () => {
    mocks.findMany.mockResolvedValue([])

    const res = await GET(makeRequest('http://localhost/api/inventory/locations'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ items: [] })
  })

  it('Location 一覧をリンク状態付きで返す', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'loc-1',
        identifier: 'ghp_****abcd',
        integrationType: 'github',
        locationType: 'secret',
        path: 'org/repo',
        lastSeenAt: '2024-01-01T00:00:00Z',
        firstDetectedAt: '2024-01-01T00:00:00Z',
        integration: { displayName: 'GitHub App' },
        nhiLinks: [{ substance: { serviceName: 'Deploy Key' } }],
        risks: [{ severity: 'high' }],
      },
      {
        id: 'loc-2',
        identifier: 'AKIA****WXYZ',
        integrationType: 'aws',
        locationType: 'access_key',
        path: 'iam/user',
        lastSeenAt: '2024-01-02T00:00:00Z',
        firstDetectedAt: '2024-01-02T00:00:00Z',
        integration: { displayName: 'AWS Prod' },
        nhiLinks: [],
        risks: [],
      },
    ])

    const res = await GET(makeRequest('http://localhost/api/inventory/locations'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toHaveLength(2)
    expect(body.items[0].isLinked).toBe(true)
    expect(body.items[0].substanceName).toBe('Deploy Key')
    expect(body.items[0].highestRiskSeverity).toBe('high')
    expect(body.items[1].isLinked).toBe(false)
    expect(body.items[1].substanceName).toBe(null)
    expect(body.items[1].highestRiskSeverity).toBe(null)
  })

  it('linkStatus=linked でフィルタできる', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'loc-1',
        identifier: 'ghp_****abcd',
        integrationType: 'github',
        locationType: 'secret',
        path: 'org/repo',
        lastSeenAt: '2024-01-01T00:00:00Z',
        firstDetectedAt: '2024-01-01T00:00:00Z',
        integration: { displayName: 'GitHub' },
        nhiLinks: [{ substance: { serviceName: 'Key' } }],
        risks: [],
      },
      {
        id: 'loc-2',
        identifier: 'AKIA****WXYZ',
        integrationType: 'aws',
        locationType: 'access_key',
        path: 'iam/user',
        lastSeenAt: '2024-01-02T00:00:00Z',
        firstDetectedAt: '2024-01-02T00:00:00Z',
        integration: { displayName: 'AWS' },
        nhiLinks: [],
        risks: [],
      },
    ])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/locations?linkStatus=linked'),
      mockCtx,
    )

    const body = await res.json()
    expect(body.items).toHaveLength(1)
    expect(body.items[0].id).toBe('loc-1')
  })

  it('linkStatus=unlinked でフィルタできる', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'loc-1',
        identifier: 'ghp_****abcd',
        integrationType: 'github',
        locationType: 'secret',
        path: 'org/repo',
        lastSeenAt: '2024-01-01T00:00:00Z',
        firstDetectedAt: '2024-01-01T00:00:00Z',
        integration: { displayName: 'GitHub' },
        nhiLinks: [{ substance: { serviceName: 'Key' } }],
        risks: [],
      },
      {
        id: 'loc-2',
        identifier: 'AKIA****WXYZ',
        integrationType: 'aws',
        locationType: 'access_key',
        path: 'iam/user',
        lastSeenAt: '2024-01-02T00:00:00Z',
        firstDetectedAt: '2024-01-02T00:00:00Z',
        integration: { displayName: 'AWS' },
        nhiLinks: [],
        risks: [],
      },
    ])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/locations?linkStatus=unlinked'),
      mockCtx,
    )

    const body = await res.json()
    expect(body.items).toHaveLength(1)
    expect(body.items[0].id).toBe('loc-2')
  })
})

describe('POST /api/inventory/locations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'key-1', integrationType: 'github' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(401)
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: '', integrationType: 'invalid' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('Location を作成して 201 を返す', async () => {
    const createdLocation = { id: 'loc-new', identifier: 'key-1', integrationType: 'github' }
    mocks.createManualLocation.mockResolvedValue(createdLocation)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'key-1', integrationType: 'github', note: 'テスト' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)

    const body = await res.json()
    expect(body.location.id).toBe('loc-new')
    expect(mocks.createManualLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        identifier: 'key-1',
        integrationType: 'github',
        note: 'テスト',
      }),
    )
  })
})
