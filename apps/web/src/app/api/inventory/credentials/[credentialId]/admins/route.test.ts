import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  addCredentialAdmin: vi.fn(),
  removeCredentialAdmin: vi.fn(),
  AdminServiceError: class AdminServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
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

const ctx = { params: Promise.resolve({ credentialId: 'cred-1' }) }
const makeRequest = (method: string) =>
  new Request('http://localhost/api/inventory/credentials/cred-1/admins', {
    method,
    body: JSON.stringify({ userId: 'user-2' }),
  }) as unknown as NextRequest

// 入力の検証など共通の動きは user-membership-routes.test.ts で確かめる。ここではこの Route の設定だけを見る
describe.each([
  ['POST', POST, mocks.addCredentialAdmin, 201],
  ['DELETE', DELETE, mocks.removeCredentialAdmin, 200],
] as const)('%s /api/inventory/credentials/:credentialId/admins', (method, handler, operation, status) => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    operation.mockResolvedValue(undefined)
  })

  it('member も操作でき、Credential の ID をサービス層に渡す', async () => {
    const res = await handler(makeRequest(method), ctx)

    expect(res.status).toBe(status)
    expect(operation).toHaveBeenCalledWith({
      credentialId: 'cred-1',
      userId: 'user-2',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })
  })

  it('inventory:manage_admins を持たないロールの場合 403 を返す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'viewer' })

    expect((await handler(makeRequest(method), ctx)).status).toBe(403)
    expect(operation).not.toHaveBeenCalled()
  })

  it('NOT_FOUND の場合 404 を返す', async () => {
    operation.mockRejectedValue(new mocks.AdminServiceError('見つかりません', 'NOT_FOUND'))

    expect((await handler(makeRequest(method), ctx)).status).toBe(404)
  })
})
