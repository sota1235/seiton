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
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  identityLocations: {
    organizationId: 'organizationId',
    archivedAt: 'archivedAt',
    serviceId: 'serviceId',
    identifier: 'identifier',
    lastSeenAt: 'lastSeenAt',
    firstDetectedAt: 'firstDetectedAt',
  },
  createManualLocation: mocks.createManualLocation,
  CredentialServiceError: class CredentialServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
  EnrichmentError: class EnrichmentError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'EnrichmentError'
    }
  },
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
        service: { id: 'lsvc-gh', name: 'GitHub' },
        type: { id: 'ltype-1', name: 'Repository Secret' },
        path: 'org/repo',
        lastSeenAt: '2024-01-01T00:00:00Z',
        firstDetectedAt: '2024-01-01T00:00:00Z',
        integration: { displayName: 'GitHub App' },
        nhiLinks: [
          { credential: { name: '旧キー', status: 'archived', service: { name: 'GitHub' }, keyType: { name: 'Deploy Key' } } },
          { credential: { name: 'CI Key', service: { name: 'GitHub' }, keyType: { name: 'Deploy Key' } } },
          { credential: { name: null, service: { name: 'Stripe' }, keyType: { name: 'API Key' } } },
        ],
      },
      {
        id: 'loc-2',
        identifier: 'AKIA****WXYZ',
        service: { id: 'lsvc-aws', name: 'AWS' },
        type: { id: 'ltype-2', name: 'IAM Access Key' },
        path: 'iam/user',
        lastSeenAt: '2024-01-02T00:00:00Z',
        firstDetectedAt: '2024-01-02T00:00:00Z',
        integration: null,
        nhiLinks: [],
      },
    ])

    const res = await GET(makeRequest('http://localhost/api/inventory/locations'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toHaveLength(2)
    expect(body.items[0].isLinked).toBe(true)
    expect(body.items[0].credentialName).toBe('CI Key')
    expect(body.items[0].credentialCount).toBe(3)
    expect(body.items[0].service).toEqual({ id: 'lsvc-gh', name: 'GitHub' })
    expect(body.items[0].type).toEqual({ id: 'ltype-1', name: 'Repository Secret' })
    expect(body.items[1].isLinked).toBe(false)
    expect(body.items[1].credentialName).toBe(null)
    expect(body.items[1].credentialCount).toBe(0)
    expect(body.items[1].integrationName).toBe(null)
  })

  it('linkStatus=linked でフィルタできる', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'loc-1',
        identifier: 'ghp_****abcd',
        service: { id: 'lsvc-gh', name: 'GitHub' },
        type: { id: 'ltype-1', name: 'Repository Secret' },
        path: 'org/repo',
        lastSeenAt: '2024-01-01T00:00:00Z',
        firstDetectedAt: '2024-01-01T00:00:00Z',
        integration: { displayName: 'GitHub' },
        nhiLinks: [{ credential: { name: null, service: { name: 'GitHub' }, keyType: { name: 'Deploy Key' } } }],
      },
      {
        id: 'loc-2',
        identifier: 'AKIA****WXYZ',
        service: { id: 'lsvc-aws', name: 'AWS' },
        type: { id: 'ltype-2', name: 'IAM Access Key' },
        path: 'iam/user',
        lastSeenAt: '2024-01-02T00:00:00Z',
        firstDetectedAt: '2024-01-02T00:00:00Z',
        integration: { displayName: 'AWS' },
        nhiLinks: [],
      },
    ])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/locations?linkStatus=linked'),
      mockCtx,
    )

    const body = await res.json()
    expect(body.items).toHaveLength(1)
    expect(body.items[0].id).toBe('loc-1')
    // 名前がない Credential は、サービスとキータイプで代える
    expect(body.items[0].credentialName).toBe('GitHub / Deploy Key')
  })

  it('linkStatus=unlinked でフィルタできる', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'loc-1',
        identifier: 'ghp_****abcd',
        service: { id: 'lsvc-gh', name: 'GitHub' },
        type: { id: 'ltype-1', name: 'Repository Secret' },
        path: 'org/repo',
        lastSeenAt: '2024-01-01T00:00:00Z',
        firstDetectedAt: '2024-01-01T00:00:00Z',
        integration: { displayName: 'GitHub' },
        nhiLinks: [{ credential: { name: null, service: { name: 'GitHub' }, keyType: { name: 'Deploy Key' } } }],
      },
      {
        id: 'loc-2',
        identifier: 'AKIA****WXYZ',
        service: { id: 'lsvc-aws', name: 'AWS' },
        type: { id: 'ltype-2', name: 'IAM Access Key' },
        path: 'iam/user',
        lastSeenAt: '2024-01-02T00:00:00Z',
        firstDetectedAt: '2024-01-02T00:00:00Z',
        integration: { displayName: 'AWS' },
        nhiLinks: [],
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

  it('typeId が ID の上限を超える場合 400 を返す', async () => {
    const res = await GET(
      makeRequest(`http://localhost/api/inventory/locations?typeId=${'a'.repeat(37)}`),
      mockCtx,
    )
    expect(res.status).toBe(400)
    expect(mocks.findMany).not.toHaveBeenCalled()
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
        body: JSON.stringify({ identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1' }),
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
        body: JSON.stringify({ identifier: '', serviceId: 'lsvc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('Location を作成して 201 を返す', async () => {
    const createdLocation = { id: 'loc-new', identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1' }
    mocks.createManualLocation.mockResolvedValue(createdLocation)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1', note: 'テスト' }),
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
        serviceId: 'lsvc-1',
        typeId: 'ltype-1',
        note: 'テスト',
        createdByUserId: 'user-1',
      }),
    )
  })

  it('adminUserIds をサービス層に渡す', async () => {
    mocks.createManualLocation.mockResolvedValue({ id: 'loc-new' })

    const res = await POST(
      makeRequest('http://localhost/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'key-1',
          serviceId: 'lsvc-1',
          typeId: 'ltype-1',
          adminUserIds: ['user-1', 'user-2'],
        }),
      }),
      mockCtx,
    )

    expect(res.status).toBe(201)
    expect(mocks.createManualLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUserIds: ['user-1', 'user-2'],
        createdByUserId: 'user-1',
      }),
    )
  })

  it('管理者に指定したユーザーが不正な場合 400 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.createManualLocation.mockRejectedValue(
      new CredentialServiceError('管理者に指定したユーザーが見つかりません', 'INVALID_ADMIN'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'key-1',
          serviceId: 'lsvc-1',
          typeId: 'ltype-1',
          adminUserIds: ['user-from-other-org'],
        }),
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })
})
