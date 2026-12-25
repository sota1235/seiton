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
  updateCredential: vi.fn(),
  EnrichmentError: class EnrichmentError extends Error {
    code: string
    constructor(message: string, code: string) {
      super(message)
      this.name = 'EnrichmentError'
      this.code = code
    }
  },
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
  updateCredential: mocks.updateCredential,
  EnrichmentError: mocks.EnrichmentError,
  CredentialServiceError: mocks.CredentialServiceError,
  ServiceConfigError: mocks.ServiceConfigError,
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

  it('enrichment: NOT_FOUND の場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)
    mocks.performEnrichment.mockRejectedValue(new mocks.EnrichmentError('Location not found', 'NOT_FOUND'))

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
        actorType: 'user',
        actorId: 'user-1',
      }),
    )
  })

  it('metadata: Credential 未紐付けの場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      nhiLinks: [],
    })

    const res = await PATCH(
      makePatchRequest({ metadata: { serviceId: 'svc-2' } }),
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect(mocks.updateCredential).not.toHaveBeenCalled()
  })

  describe('metadata: サービス層への委譲', () => {
    const LINKED_LOCATION = {
      id: 'loc-1',
      organizationId: 'org-1',
      nhiLinks: [{ credentialId: 'cred-1' }],
    }

    it('セッションの組織 ID を付けて updateCredential に委譲し、Route 内で直接 UPDATE しない', async () => {
      mocks.findFirst.mockResolvedValue(LINKED_LOCATION)
      mocks.updateCredential.mockResolvedValue({ id: 'cred-1', purpose: 'CI 用' })

      const res = await PATCH(
        makePatchRequest({ metadata: { purpose: 'CI 用', ownerTeamId: 'team-1' } }),
        mockCtx,
      )

      expect(res.status).toBe(200)
      expect((await res.json()).credential).toEqual({ id: 'cred-1', purpose: 'CI 用' })
      expect(mocks.updateCredential).toHaveBeenCalledWith({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        updates: { purpose: 'CI 用', ownerTeamId: 'team-1' },
        actorType: 'user',
        actorId: 'user-1',
      })
      // 所有確認を迂回する経路（identity_credentials の直接 UPDATE・監査ログの直接記録）を使わない
      expect(mocks.update).not.toHaveBeenCalled()
      expect(mocks.createAuditLog).not.toHaveBeenCalled()
    })

    it('他組織のオーナーチームを指定した場合（サービス層が NOT_FOUND）404 を返す', async () => {
      mocks.findFirst.mockResolvedValue(LINKED_LOCATION)
      mocks.updateCredential.mockRejectedValue(
        new mocks.CredentialServiceError('Team not found', 'NOT_FOUND'),
      )

      const res = await PATCH(
        makePatchRequest({ metadata: { ownerTeamId: 'other-org-team' } }),
        mockCtx,
      )

      expect(res.status).toBe(404)
    })

    it('他組織のサービス・キータイプを指定した場合（サービス層が TENANT_MISMATCH）400 を返す', async () => {
      mocks.findFirst.mockResolvedValue(LINKED_LOCATION)
      mocks.updateCredential.mockRejectedValue(
        new mocks.ServiceConfigError(
          'Service not found or does not belong to this organization',
          'TENANT_MISMATCH',
        ),
      )

      const res = await PATCH(
        makePatchRequest({ metadata: { serviceId: 'other-org-svc', keyTypeId: 'other-org-kt' } }),
        mockCtx,
      )

      expect(res.status).toBe(400)
    })

    it('接続中インテグレーションの管理 Credential の service / keyType 変更は 409 を返す', async () => {
      mocks.findFirst.mockResolvedValue(LINKED_LOCATION)
      const locked = Object.assign(new Error('接続中は変更できません'), {
        name: 'ManagedInventoryError',
        code: 'MANAGED_BY_INTEGRATION',
        integrationId: 'int-1',
      })
      mocks.updateCredential.mockRejectedValue(locked)

      const res = await PATCH(
        makePatchRequest({ metadata: { serviceId: 'svc-2', keyTypeId: 'kt-2' } }),
        mockCtx,
      )

      expect(res.status).toBe(409)
      expect((await res.json()).code).toBe('MANAGED_BY_INTEGRATION')
    })
  })
})
