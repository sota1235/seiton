import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  linkLocationToCredential: vi.fn(),
  unlinkLocationFromCredential: vi.fn(),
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
    linkLocationToCredential: mocks.linkLocationToCredential,
    unlinkLocationFromCredential: mocks.unlinkLocationFromCredential,
    CredentialServiceError,
    EnrichmentError: class EnrichmentError extends Error {
      constructor(message: string, public readonly code: string) {
        super(message)
        this.name = 'EnrichmentError'
      }
    },
    ServiceConfigError: class ServiceConfigError extends Error {
      constructor(message: string, public readonly code: string) {
        super(message)
        this.name = 'ServiceConfigError'
      }
    },
  }
})

import { POST, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string, options?: RequestInit): NextRequest {
  return new Request(url, options) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ credentialId: 'cred-1' }) }

describe('POST /api/inventory/credentials/[credentialId]/links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(401)
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('Credential または Location が見つからない場合 404 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.linkLocationToCredential.mockRejectedValue(
      new CredentialServiceError('Not found', 'NOT_FOUND'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(404)
  })

  it('既にリンク済みの場合 409 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.linkLocationToCredential.mockRejectedValue(
      new CredentialServiceError('Already linked', 'ALREADY_LINKED'),
    )

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(409)
  })

  it('正常にリンクを作成して 201 を返す', async () => {
    mocks.linkLocationToCredential.mockResolvedValue(undefined)

    const res = await POST(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)

    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mocks.linkLocationToCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
      }),
    )
  })
})

describe('DELETE /api/inventory/credentials/[credentialId]/links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(401)
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
  })

  it('リンクが見つからない場合 404 を返す', async () => {
    const { CredentialServiceError } = await import('@seiton/db')
    mocks.unlinkLocationFromCredential.mockRejectedValue(
      new CredentialServiceError('Not found', 'NOT_FOUND'),
    )

    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(404)
  })

  it('正常にリンクを削除して 200 を返す', async () => {
    mocks.unlinkLocationFromCredential.mockResolvedValue(undefined)

    const res = await DELETE(
      makeRequest('http://localhost/api/inventory/credentials/cred-1/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationId: 'loc-1' }),
      }),
      mockCtx,
    )
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mocks.unlinkLocationFromCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
      }),
    )
  })
})
