import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
  createCredential: vi.fn(),
  ilike: vi.fn(),
}))

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>()
  mocks.ilike.mockImplementation(actual.ilike)
  return { ...actual, ilike: mocks.ilike }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityCredentials: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  identityCredentials: {
    organizationId: 'organizationId',
    serviceId: 'serviceId',
    id: 'id',
    identifierHint: 'identifierHint',
    name: 'name',
    createdAt: 'createdAt',
    status: 'status',
  },
  createCredential: mocks.createCredential,
  CredentialServiceError: class extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
  ServiceConfigError: class extends Error {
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

describe('GET /api/inventory/credentials', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findMany.mockResolvedValue([])
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest('http://localhost/api/inventory/credentials'), mockCtx)

    expect(res.status).toBe(401)
  })

  it('空の一覧を返す', async () => {
    mocks.findMany.mockResolvedValue([])

    const res = await GET(makeRequest('http://localhost/api/inventory/credentials'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ items: [], hasMore: false })
  })

  it('上限の 1000 件で切り、続きがあることを知らせる', async () => {
    const row = (_: unknown, i: number) => ({ id: `cred-${i}`, nhiLinks: [], service: {}, keyType: {} })
    mocks.findMany.mockResolvedValueOnce(Array.from({ length: 1001 }, row))
    const over = await (await GET(makeRequest('http://localhost/api/inventory/credentials'), mockCtx)).json()
    expect(over.items).toHaveLength(1000)
    expect(over.hasMore).toBe(true)
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ limit: 1001 }))

    mocks.findMany.mockResolvedValueOnce(Array.from({ length: 1000 }, row))
    const exact = await (await GET(makeRequest('http://localhost/api/inventory/credentials'), mockCtx)).json()
    expect(exact.items).toHaveLength(1000)
    expect(exact.hasMore).toBe(false)
  })

  it('Credential 一覧を設置場所数（アーカイブ済み Location を除く）付きで返す', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'cred-1',
        serviceId: 'svc-1',
        keyTypeId: 'kt-1',
        purpose: 'CI/CD',
        ownerTeamId: 'team-1',
        sensitivityLevel: 'high',
        lastRotatedAt: '2024-01-01T00:00:00Z',
        rotationPeriodDays: 90,
        status: 'active',
        createdAt: '2024-01-01T00:00:00Z',
        nhiLinks: [
          { location: { archivedAt: null } },
          { location: { archivedAt: null } },
          { location: { archivedAt: '2024-06-01T00:00:00Z' } },
        ],
        ownerTeam: { name: 'Platform' },
        service: { id: 'svc-1', name: 'Deploy Bot', iconUrl: null },
        keyType: { id: 'kt-1', name: 'pat' },
      },
    ])

    const res = await GET(makeRequest('http://localhost/api/inventory/credentials'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toHaveLength(1)
    expect(body.items[0].locationCount).toBe(2)
  })

  it('serviceId でフィルタする', async () => {
    mocks.findMany.mockResolvedValue([])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/credentials?serviceId=svc-1'),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.anything(),
      }),
    )
  })

  it('search で名前を部分一致検索する（LIKE のメタ文字はエスケープする）', async () => {
    const res = await GET(
      makeRequest('http://localhost/api/inventory/credentials?search=deploy_100%25'),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(mocks.ilike).toHaveBeenCalledWith('name', '%deploy\\_100\\%%')
  })

  it('一覧の各行に名前を含める', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'cred-1',
        name: '本番デプロイ用',
        service: { id: 'svc-1', name: 'GitHub', iconUrl: null },
        keyType: { id: 'kt-1', name: 'PAT' },
        purpose: null,
        ownerTeam: null,
        ownerTeamId: null,
        sensitivityLevel: 'medium',
        lastRotatedAt: null,
        rotationPeriodDays: null,
        status: 'active',
        issuerStatus: null,
        issuerMissingSince: null,
        plannedAction: null,
        sourceIntegrationId: null,
        nhiLinks: [],
        createdAt: '2025-01-01T00:00:00Z',
        managedIntegration: null,
      },
    ])

    const res = await GET(makeRequest('http://localhost/api/inventory/credentials'), mockCtx)
    const body = await res.json()
    expect(body.items[0].name).toBe('本番デプロイ用')
  })

  it('status=all で全件取得する', async () => {
    mocks.findMany.mockResolvedValue([])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/credentials?status=all'),
      mockCtx,
    )

    expect(res.status).toBe(200)
  })

  it('keyTypeId が ID の上限を超える場合 400 を返す', async () => {
    const res = await GET(
      makeRequest(`http://localhost/api/inventory/credentials?keyTypeId=${'a'.repeat(37)}`),
      mockCtx,
    )
    expect(res.status).toBe(400)
    expect(mocks.findMany).not.toHaveBeenCalled()
  })
})

describe('POST /api/inventory/credentials', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyTypeId: 'kt-1' }), // serviceId 欠落
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('Credential を作成して 201 を返す', async () => {
    mocks.createCredential.mockResolvedValue({
      id: 'cred-new',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
    })

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId: 'svc-1', keyTypeId: 'kt-1' }),
      }),
      mockCtx,
    )

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.credential.serviceId).toBe('svc-1')
    expect(mocks.createCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        serviceId: 'svc-1',
        keyTypeId: 'kt-1',
        createdByUserId: 'user-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('adminUserIds をサービス層に渡す', async () => {
    mocks.createCredential.mockResolvedValue({ id: 'cred-new', serviceId: 'svc-1' })

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: 'svc-1',
          keyTypeId: 'kt-1',
          adminUserIds: ['user-1', 'user-2'],
        }),
      }),
      mockCtx,
    )

    expect(res.status).toBe(201)
    expect(mocks.createCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUserIds: ['user-1', 'user-2'],
        createdByUserId: 'user-1',
      }),
    )
  })

  it('管理者に指定したユーザーが不正な場合 400 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.createCredential.mockRejectedValue(
      new CredentialServiceError('管理者に指定したユーザーが見つかりません', 'INVALID_ADMIN'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: 'svc-1',
          keyTypeId: 'kt-1',
          adminUserIds: ['user-from-other-org'],
        }),
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })
})
