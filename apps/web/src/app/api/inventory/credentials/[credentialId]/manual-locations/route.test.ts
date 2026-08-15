import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  createManualLocationForCredential: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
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
        organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
        users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
      },
    },
    organizations: { id: 'id' },
    users: { id: 'id' },
    eq: vi.fn(),
    createManualLocationForCredential: mocks.createManualLocationForCredential,
    CredentialServiceError,
    ServiceConfigError: class ServiceConfigError extends Error {
      constructor(message: string, public readonly code: string) {
        super(message)
        this.name = 'ServiceConfigError'
      }
    },
    EnrichmentError: class EnrichmentError extends Error {
      constructor(message: string, public readonly code: string) {
        super(message)
        this.name = 'EnrichmentError'
      }
    },
  }
})

import { POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string, options?: RequestInit): NextRequest {
  return new Request(url, options) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ credentialId: 'cred-1' }) }

describe('POST /api/inventory/credentials/[credentialId]/manual-locations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/manual-locations', {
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
      makeRequest('http://localhost/api/inventory/credentials/cred-1/manual-locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: '', serviceId: 'lsvc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('Credential が見つからない場合 404 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.createManualLocationForCredential.mockRejectedValue(
      new CredentialServiceError('Credential not found', 'NOT_FOUND'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/manual-locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(404)
  })

  it('重複識別子の場合 409 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.createManualLocationForCredential.mockRejectedValue(
      new CredentialServiceError('同じ識別子の location が既に存在します', 'DUPLICATE'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/manual-locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(409)
  })

  it('Location を作成して Credential に紐付け、201 を返す', async () => {
    const createdLocation = { id: 'loc-new', identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1' }
    mocks.createManualLocationForCredential.mockResolvedValue(createdLocation)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/manual-locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1', note: 'テスト' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)

    const body = await res.json()
    expect(body.location.id).toBe('loc-new')
    expect(mocks.createManualLocationForCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        credentialId: 'cred-1',
        identifier: 'key-1',
        serviceId: 'lsvc-1',
        typeId: 'ltype-1',
        note: 'テスト',
        createdByUserId: 'user-1',
      }),
    )
  })

  it('adminUserIds をサービス層に渡す', async () => {
    mocks.createManualLocationForCredential.mockResolvedValue({ id: 'loc-new' })

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/manual-locations', {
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
    expect(mocks.createManualLocationForCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUserIds: ['user-1', 'user-2'],
        createdByUserId: 'user-1',
      }),
    )
  })

  it('管理者に指定したユーザーが不正な場合 400 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.createManualLocationForCredential.mockRejectedValue(
      new CredentialServiceError('管理者に指定したユーザーが見つかりません', 'INVALID_ADMIN'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/manual-locations', {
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
