import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  updateUserRole: vi.fn(),
  removeUser: vi.fn(),
  userFindFirst: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  updateUserRole: mocks.updateUserRole,
  removeUser: mocks.removeUser,
  UserServiceError: class UserServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'UserServiceError'
    }
  },
}))

import { DELETE, PATCH } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }

function makeRequest(body?: unknown): NextRequest {
  const opts: RequestInit = { method: 'PATCH' }
  if (body) {
    opts.headers = { 'Content-Type': 'application/json' }
    opts.body = JSON.stringify(body)
  }
  return new Request('http://localhost/api/users/user-2', opts) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ userId: 'user-2' }) }

describe('PATCH /api/users/:userId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await PATCH(makeRequest({ role: 'admin' }), mockCtx)
    expect(res.status).toBe(401)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await PATCH(makeRequest({ role: 'admin' }), mockCtx)
    expect(res.status).toBe(403)
  })

  it('ロールを更新して返す', async () => {
    mocks.updateUserRole.mockResolvedValue({ id: 'user-2', role: 'admin' })

    const res = await PATCH(makeRequest({ role: 'admin' }), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.user.role).toBe('admin')
  })

  it('無効なロール値の場合 400 を返す', async () => {
    const res = await PATCH(makeRequest({ role: 'superadmin' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('ユーザーが見つからない場合 404 を返す', async () => {
    const { UserServiceError } = await import('@seiton/db')
    mocks.updateUserRole.mockRejectedValue(new UserServiceError('Not found', 'NOT_FOUND'))

    const res = await PATCH(makeRequest({ role: 'admin' }), mockCtx)
    expect(res.status).toBe(404)
  })

  it('自分自身のロール変更の場合 400 を返す', async () => {
    const { UserServiceError } = await import('@seiton/db')
    mocks.updateUserRole.mockRejectedValue(new UserServiceError('自分自身のロールは変更できません', 'SELF_ROLE_CHANGE'))

    const res = await PATCH(makeRequest({ role: 'member' }), mockCtx)
    expect(res.status).toBe(400)
  })
})

describe('DELETE /api/users/:userId', () => {
  const del = () =>
    DELETE(new Request('http://localhost/api/users/user-2', { method: 'DELETE' }) as unknown as NextRequest, mockCtx)

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
  })

  it('admin は、自分の組織のユーザーを外せる', async () => {
    expect((await del()).status).toBe(204)
    expect(mocks.removeUser).toHaveBeenCalledWith({
      targetUserId: 'user-2',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })
  })

  it('member は外せない', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    expect((await del()).status).toBe(403)
    expect(mocks.removeUser).not.toHaveBeenCalled()
  })
})
