import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  updateUserRole: vi.fn(),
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
  UserServiceError: class UserServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'UserServiceError'
    }
  },
}))

import { PATCH } from './route'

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

  it('最後の管理者を降格しようとした場合 409 と理由を返す（500 にしない）', async () => {
    const { UserServiceError } = await import('@seiton/db')
    mocks.updateUserRole.mockRejectedValue(new UserServiceError('組織に最低1人の管理者が必要です', 'LAST_ADMIN'))

    const res = await PATCH(makeRequest({ role: 'member' }), mockCtx)

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: '組織に最低1人の管理者が必要です' })
  })
})
