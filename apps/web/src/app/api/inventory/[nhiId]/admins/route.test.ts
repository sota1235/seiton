import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  organizationsFindFirst: vi.fn(),
  addLocationAdmin: vi.fn(),
  removeLocationAdmin: vi.fn(),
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
      organizations: { findFirst: mocks.organizationsFindFirst },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  addLocationAdmin: mocks.addLocationAdmin,
  removeLocationAdmin: mocks.removeLocationAdmin,
  AdminServiceError: mocks.AdminServiceError,
}))

import { POST, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({ nhiId: 'loc-1' }) }

function makeRequest(method: string, body: unknown): NextRequest {
  return new Request('http://localhost/api/inventory/loc-1/admins', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/inventory/:nhiId/admins', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1' })
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.addLocationAdmin.mockResolvedValue({ id: 'admin-1', locationId: 'loc-1', userId: 'user-2' })
  })

  it('未認証の場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.addLocationAdmin).not.toHaveBeenCalled()
  })

  it('inventory:manage_admins を持たないロールの場合 403 を返す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'viewer' })

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.addLocationAdmin).not.toHaveBeenCalled()
  })

  it.each(['admin', 'member'])('%s は管理者を追加できる', async (role) => {
    mocks.usersFindFirst.mockResolvedValue({ role })

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(201)
    expect(mocks.addLocationAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        userId: 'user-2',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makeRequest('POST', {}), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.addLocationAdmin).not.toHaveBeenCalled()
  })

  it('NOT_FOUND の場合 404 を返す', async () => {
    mocks.addLocationAdmin.mockRejectedValue(
      new mocks.AdminServiceError('Location が見つかりません', 'NOT_FOUND'),
    )

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(404)
  })

  it('ALREADY_ADMIN の場合 409 を返す', async () => {
    mocks.addLocationAdmin.mockRejectedValue(
      new mocks.AdminServiceError('このユーザーは既に管理者です', 'ALREADY_ADMIN'),
    )

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(409)
  })
})

describe('DELETE /api/inventory/:nhiId/admins', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1' })
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.removeLocationAdmin.mockResolvedValue(undefined)
  })

  it('未認証の場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.removeLocationAdmin).not.toHaveBeenCalled()
  })

  it('inventory:manage_admins を持たないロールの場合 403 を返す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'viewer' })

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.removeLocationAdmin).not.toHaveBeenCalled()
  })

  it('管理者を削除する', async () => {
    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.removeLocationAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc-1',
        userId: 'user-2',
        organizationId: 'org-1',
      }),
    )
  })

  it('NOT_FOUND の場合 404 を返す', async () => {
    mocks.removeLocationAdmin.mockRejectedValue(
      new mocks.AdminServiceError('管理者が見つかりません', 'NOT_FOUND'),
    )

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)

    expect(res.status).toBe(404)
  })
})
