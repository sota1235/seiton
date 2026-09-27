import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  addCredentialAdmin: vi.fn(),
  removeCredentialAdmin: vi.fn(),
  AdminServiceError: class AdminServiceError extends Error {
    code: string
    constructor(message: string, code: string) {
      super(message)
      this.name = 'AdminServiceError'
      this.code = code
    }
  },
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  addCredentialAdmin: mocks.addCredentialAdmin,
  removeCredentialAdmin: mocks.removeCredentialAdmin,
  AdminServiceError: mocks.AdminServiceError,
}))

import { POST, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({ credentialId: 'cred-1' }) }

function makeRequest(method: string, body: unknown): NextRequest {
  return new Request('http://localhost/api/inventory/credentials/cred-1/admins', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/inventory/credentials/:credentialId/admins', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.addCredentialAdmin.mockResolvedValue({ id: 'admin-1', credentialId: 'cred-1', userId: 'user-2' })
  })

  it('未認証の場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.addCredentialAdmin).not.toHaveBeenCalled()
  })

  it('inventory:manage_admins を持たないロールの場合 403 を返す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'viewer' })

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.addCredentialAdmin).not.toHaveBeenCalled()
  })

  it.each(['admin', 'member'])('%s は管理者を追加できる', async (role) => {
    mocks.usersFindFirst.mockResolvedValue({ role })

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(201)
    expect(mocks.addCredentialAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'cred-1',
        userId: 'user-2',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makeRequest('POST', { invalid: true }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.addCredentialAdmin).not.toHaveBeenCalled()
  })

  it('NOT_FOUND の場合 404 を返す', async () => {
    mocks.addCredentialAdmin.mockRejectedValue(
      new mocks.AdminServiceError('Credential が見つかりません', 'NOT_FOUND'),
    )

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(404)
  })

  it('ALREADY_ADMIN の場合 409 を返す', async () => {
    mocks.addCredentialAdmin.mockRejectedValue(
      new mocks.AdminServiceError('このユーザーは既に管理者です', 'ALREADY_ADMIN'),
    )

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(409)
  })
})

describe('DELETE /api/inventory/credentials/:credentialId/admins', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.removeCredentialAdmin.mockResolvedValue(undefined)
  })

  it('未認証の場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.removeCredentialAdmin).not.toHaveBeenCalled()
  })

  it('inventory:manage_admins を持たないロールの場合 403 を返す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'viewer' })

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.removeCredentialAdmin).not.toHaveBeenCalled()
  })

  it.each(['admin', 'member'])('%s は管理者を削除できる', async (role) => {
    mocks.usersFindFirst.mockResolvedValue({ role })

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.removeCredentialAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'cred-1',
        userId: 'user-2',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await DELETE(makeRequest('DELETE', { invalid: true }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.removeCredentialAdmin).not.toHaveBeenCalled()
  })

  it('NOT_FOUND の場合 404 を返す', async () => {
    mocks.removeCredentialAdmin.mockRejectedValue(
      new mocks.AdminServiceError('管理者が見つかりません', 'NOT_FOUND'),
    )

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(404)
  })
})
