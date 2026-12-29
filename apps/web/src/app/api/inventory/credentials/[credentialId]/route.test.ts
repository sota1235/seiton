import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  updateCredential: vi.fn(),
  archiveCredential: vi.fn(),
  getLeakByIdentifier: vi.fn(),
  usersFindFirst: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))

beforeEach(() => {
  mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
})
vi.mock('@seiton/db', () => {
  class CredentialServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'CredentialServiceError'
    }
  }
  return {
    db: {
      query: {
        identityCredentials: { findFirst: mocks.findFirst },
        auditLogs: { findMany: mocks.findMany },
        organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
        users: { findFirst: mocks.usersFindFirst },
      },
    },
    organizations: { id: 'id' },
    users: { id: 'id' },
    identityCredentials: {
      id: 'id',
      organizationId: 'organizationId',
    },
    nhiLinks: {},
    auditLogs: {
      organizationId: 'organizationId',
      resourceType: 'resourceType',
      resourceId: 'resourceId',
      createdAt: 'createdAt',
      before: 'before',
      after: 'after',
    },
    updateCredential: mocks.updateCredential,
    archiveCredential: mocks.archiveCredential,
    getLeakByIdentifier: mocks.getLeakByIdentifier,
    getCredentialReplacements: async () => ({ replaces: null, replacedBy: null }),
    CredentialServiceError,
    RESOURCE_TYPES: {
      IDENTITY_CREDENTIAL: 'identity_credential',
      NHI_LINK: 'nhi_link',
    },
  }
})

import { GET, PATCH, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string, options?: RequestInit): NextRequest {
  return new Request(url, options) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ credentialId: 'cred-1' }) }

describe('GET /api/inventory/credentials/[credentialId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findMany.mockResolvedValue([]).mockResolvedValue([])
  })

  it('Credential が見つからない場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const res = await GET(
      makeRequest('http://localhost/api/inventory/credentials/cred-1'),
      mockCtx,
    )
    expect(res.status).toBe(404)
  })

  it('Credential 詳細を返す', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      purpose: 'CI/CD',
      permissions: 'repo',
      sensitivityLevel: 'high',
      ownerTeamId: 'team-1',
      ownerTeam: { id: 'team-1', name: 'Platform' },
      identifierHint: 'abcd',
      configUrl: 'https://console.cloud.google.com/apis/credentials/key/abcd?project=my-project',
      lastRotatedAt: null,
      rotationPeriodDays: 90,
      status: 'active',
      enrichedAt: '2024-01-01T00:00:00Z',
      enrichmentSource: 'web',
      createdAt: '2024-01-01T00:00:00Z',
      service: { id: 'svc-1', name: 'Deploy Bot', iconUrl: null },
      keyType: { id: 'kt-1', name: 'pat' },
      nhiLinks: [
        {
          location: {
            id: 'loc-1',
            identifier: 'ghp_****abcd',
            service: { id: 'lsvc-gh', name: 'GitHub' },
            path: 'my-org/repo/.github/workflows/ci.yml',
            lastSeenAt: '2024-01-01T00:00:00Z',
          },
        },
      ],
      admins: [
        {
          id: 'admin-1',
          user: { id: 'user-2', name: 'Admin User', email: 'admin@example.com' },
          createdAt: '2024-01-01T00:00:00Z',
        },
      ],
    })
    mocks.findMany.mockResolvedValue([])
    mocks.getLeakByIdentifier.mockResolvedValue({ id: 'leak-1' })

    const res = await GET(
      makeRequest('http://localhost/api/inventory/credentials/cred-1'),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.credential.id).toBe('cred-1')
    expect(mocks.getLeakByIdentifier).toHaveBeenCalledWith(expect.any(String), 'abcd')
    expect(body.leak).toEqual({ id: 'leak-1' })
    expect(body.credential.service).toEqual({ id: 'svc-1', name: 'Deploy Bot', iconUrl: null })
    expect(body.credential.keyType).toEqual({ id: 'kt-1', name: 'pat' })
    expect(body.linkedLocations).toHaveLength(1)
    expect(body.linkedLocations[0].id).toBe('loc-1')
    expect(body.hasMore).toBe(false)
  })

  it('ログが6件以上ある場合プレビューは5件に制限され hasMore が true になる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      status: 'active',
      nhiLinks: [],
      admins: [],
      service: { id: 'svc-1', name: 'Deploy Bot', iconUrl: null },
      keyType: { id: 'kt-1', name: 'pat' },
    })
    // limit: 6 で取得されるので、6件返すと hasMore=true
    const credentialLogs = Array.from({ length: 6 }, (_, i) => ({
      id: `log-${i}`,
      action: 'credential.update',
      createdAt: new Date(2024, 0, 6 - i).toISOString(),
    }))
    mocks.findMany
      .mockResolvedValueOnce(credentialLogs)
      .mockResolvedValueOnce([])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/credentials/cred-1'),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.logs).toHaveLength(5)
    expect(body.hasMore).toBe(true)
  })
})

describe('PATCH /api/inventory/credentials/[credentialId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('member 権限でも名前を編集でき、操作者として監査ログ用の actor を渡す', async () => {
    mocks.usersFindFirst.mockResolvedValueOnce({ role: 'member' })
    mocks.updateCredential.mockResolvedValue({ id: 'cred-1', name: 'メンバーが付けた名前' })

    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'メンバーが付けた名前' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)
    expect(mocks.updateCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        updates: { name: 'メンバーが付けた名前' },
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sensitivityLevel: 'invalid' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('Credential を更新する', async () => {
    mocks.updateCredential.mockResolvedValue({ id: 'cred-1', serviceId: 'svc-2' })

    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId: 'svc-2' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.credential.serviceId).toBe('svc-2')
  })

  it('名前を更新する（前後の空白は除く）', async () => {
    mocks.updateCredential.mockResolvedValue({ id: 'cred-1', name: '本番デプロイ用' })

    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '  本番デプロイ用  ' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)
    expect(mocks.updateCredential).toHaveBeenCalledWith(
      expect.objectContaining({ updates: { name: '本番デプロイ用' }, actor: { actorType: 'user', actorId: 'user-1' } }),
    )
  })

  it('空文字の名前は null（名前を消す）としてサービス層に渡す', async () => {
    mocks.updateCredential.mockResolvedValue({ id: 'cred-1', name: null })

    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '   ' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)
    expect(mocks.updateCredential).toHaveBeenCalledWith(
      expect.objectContaining({ updates: { name: null } }),
    )
  })

  it('用途・チーム・ローテーション間隔の値を消す指定を、null としてサービス層に渡す', async () => {
    mocks.updateCredential.mockResolvedValue({ id: 'cred-1' })

    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: '', ownerTeamId: null, rotationPeriodDays: null }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)
    expect(mocks.updateCredential).toHaveBeenCalledWith(
      expect.objectContaining({ updates: { purpose: null, ownerTeamId: null, rotationPeriodDays: null } }),
    )
  })

  it('上限を超える名前は 400 を返す', async () => {
    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'a'.repeat(201) }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
    expect(mocks.updateCredential).not.toHaveBeenCalled()
  })

  it('lastRotatedAt を更新する', async () => {
    const isoDate = '2025-06-15T00:00:00.000Z'
    mocks.updateCredential.mockResolvedValue({ id: 'cred-1', lastRotatedAt: isoDate })

    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastRotatedAt: isoDate }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)

    expect(mocks.updateCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        updates: expect.objectContaining({
          lastRotatedAt: new Date(isoDate),
        }),
      }),
    )
  })

  it('lastRotatedAt を null にクリアする', async () => {
    mocks.updateCredential.mockResolvedValue({ id: 'cred-1', lastRotatedAt: null })

    const res = await PATCH(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastRotatedAt: null }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)

    expect(mocks.updateCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        updates: expect.objectContaining({
          lastRotatedAt: null,
        }),
      }),
    )
  })
})

describe('DELETE /api/inventory/credentials/[credentialId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('Credential をアーカイブする', async () => {
    mocks.archiveCredential.mockResolvedValue(undefined)

    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/credentials/cred-1', { method: 'DELETE' }),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mocks.archiveCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'cred-1',
        organizationId: 'org-1',
      }),
    )
  })
})
