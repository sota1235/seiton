import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  createManualLocation: vi.fn(),
  linkLocationToCredential: vi.fn(),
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
    createManualLocation: mocks.createManualLocation,
    linkLocationToCredential: mocks.linkLocationToCredential,
    CredentialServiceError,
    LocationConfigError: class LocationConfigError extends Error {
      constructor(message: string, public readonly code: string) {
        super(message)
        this.name = 'LocationConfigError'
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
    mocks.createManualLocation.mockResolvedValue({ id: 'loc-new' })
    mocks.linkLocationToCredential.mockRejectedValue(
      new CredentialServiceError('Not found', 'NOT_FOUND'),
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

  it('Location を作成して Credential に紐付け、201 を返す', async () => {
    const createdLocation = { id: 'loc-new', identifier: 'key-1', serviceId: 'lsvc-1', typeId: 'ltype-1' }
    mocks.createManualLocation.mockResolvedValue(createdLocation)
    mocks.linkLocationToCredential.mockResolvedValue(undefined)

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
    expect(mocks.createManualLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        identifier: 'key-1',
        serviceId: 'lsvc-1',
        typeId: 'ltype-1',
        note: 'テスト',
      }),
    )
    expect(mocks.linkLocationToCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'cred-1',
        locationId: 'loc-new',
        organizationId: 'org-1',
      }),
    )
  })
})
