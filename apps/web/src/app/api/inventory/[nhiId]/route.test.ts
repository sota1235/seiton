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
      identityCredentials: { findFirst: vi.fn() },
      nhiLinks: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
    insert: mocks.insert,
    update: mocks.update,
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  identityLocations: {},
  identityCredentials: {},
  nhiLinks: {},
  createAuditLog: mocks.createAuditLog,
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
      service: { id: 'lsvc-gh', name: 'GitHub' },
      type: { id: 'ltype-1', name: 'Repository Secret' },
      path: 'org/repo',
      configUrl: 'https://github.com/org/repo/settings/secrets/actions',
      rawMetadata: null,
      setterEmail: 'user@example.com',
      firstDetectedAt: '2024-01-01T00:00:00Z',
      lastSeenAt: '2024-01-01T00:00:00Z',
      integration: { displayName: 'GitHub App' },
      nhiLinks: [],
      admins: [],
    })

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.location.identifier).toBe('ghp_****abcd')
    expect(body.location.service).toEqual({ id: 'lsvc-gh', name: 'GitHub' })
    expect(body.location.type).toEqual({ id: 'ltype-1', name: 'Repository Secret' })
    // 実態（外部サービスの設定ページ）へのリンク
    expect(body.location.configUrl).toBe('https://github.com/org/repo/settings/secrets/actions')
    expect(body.credential).toBe(null)
    expect(body.credentials).toEqual([])
    expect(body.relatedLocations).toEqual([])
  })

  it('紐付いた Credential をすべて、稼働中のものから返す', async () => {
    const credential = (id: string, name: string, status: string) => ({
      id,
      name,
      status,
      service: { id: 'svc-1', name: 'GitHub', iconUrl: null },
      keyType: { id: 'kt-1', name: 'Deploy Key' },
      ownerTeam: null,
    })
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      service: { id: 'lsvc-gh', name: 'GitHub' },
      type: { id: 'ltype-1', name: 'Repository Secret' },
      integration: null,
      nhiLinks: [
        { credential: credential('old', '旧キー', 'archived') },
        { credential: credential('new', '新キー', 'active') },
      ],
      admins: [],
    })
    const related = { id: 'loc-2', identifier: 'other', path: '', lastSeenAt: '2024-01-01', service: { name: 'AWS' } }
    // 両方の Credential が置かれている Location は 1 回だけ返す
    mocks.findMany.mockResolvedValue([{ location: { id: 'loc-1' } }, { location: related }, { location: related }])

    const body = await (await GET(makeGetRequest(), mockCtx)).json()

    expect(body.credentials.map((c: { id: string }) => c.id)).toEqual(['new', 'old'])
    expect(body.credential.id).toBe('new')
    expect(body.relatedLocations.map((l: { id: string }) => l.id)).toEqual(['loc-2'])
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
      makePatchRequest({ enrichment: { serviceId: 'svc-1', keyTypeId: 'kt-1' } }),
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('不正なリクエストボディの場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'loc-1', nhiLinks: [] })

    const res = await PATCH(makePatchRequest({ invalid: true }), mockCtx)

    expect(res.status).toBe(400)
  })

  it('enrichment: adminUserIds が上限（50 件）を超える場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'loc-1', nhiLinks: [] })

    const res = await PATCH(
      makePatchRequest({
        enrichment: {
          serviceId: 'svc-1',
          keyTypeId: 'kt-1',
          adminUserIds: Array.from({ length: 51 }, (_, i) => `user-${i}`),
        },
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect(mocks.performEnrichment).not.toHaveBeenCalled()
  })

  it('enrichment: Location が見つからない場合 404 を返し、Credential を作らない', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const res = await PATCH(
      makePatchRequest({ enrichment: { serviceId: 'svc-1', keyTypeId: 'kt-1' } }),
      mockCtx,
    )

    expect(res.status).toBe(404)
    expect(mocks.performEnrichment).not.toHaveBeenCalled()
  })

  it('enrichment: サービス層の NOT_FOUND を 404 に変換する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'loc-1' })
    mocks.performEnrichment.mockRejectedValue(new mocks.EnrichmentError('Team not found', 'NOT_FOUND'))

    const res = await PATCH(
      makePatchRequest({ enrichment: { serviceId: 'svc-1', keyTypeId: 'kt-1' } }),
      mockCtx,
    )

    expect(res.status).toBe(404)
  })

  it('enrichment: Credential を作成する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.performEnrichment.mockResolvedValue({
      credential: { id: 'new-id', serviceId: 'svc-1' },
      linkedLocationCount: 1,
    })

    const res = await PATCH(
      makePatchRequest({
        enrichment: { serviceId: 'svc-1', keyTypeId: 'kt-1' },
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.credential.id).toBe('new-id')
    expect(body.linkedCount).toBe(1)
    expect(mocks.performEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        organizationId: 'org-1',
        enrichmentSource: 'web',
        createdByUserId: 'user-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('Credential の項目だけを直接書き換えるボディは受け付けない', async () => {
    // 更新は PATCH /api/inventory/credentials/:credentialId（サービス層の検証を通る）だけで行う
    mocks.findFirst.mockResolvedValue({ id: 'loc-1', nhiLinks: [{ credentialId: 'cred-1' }] })

    const res = await PATCH(
      makePatchRequest({ metadata: { serviceId: 'svc-2', ownerTeamId: 'team-2' } }),
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
