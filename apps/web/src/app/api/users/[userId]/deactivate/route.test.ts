import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  deactivateUser: vi.fn(),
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
  deactivateUser: mocks.deactivateUser,
  UserServiceError: class UserServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'UserServiceError'
    }
  },
}))

import { POST } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/users/user-2/deactivate', { method: 'POST' }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ userId: 'user-2' }) }

/** サービス層が返す users の行（内部の列を含む） */
const USER_ROW = {
  id: 'user-2',
  organizationId: 'org-1',
  name: 'Bob',
  email: 'bob@example.com',
  slackUserId: 'UBOB000001',
  role: 'member',
  deactivatedAt: new Date('2026-12-25T00:00:00Z'),
  sessionVersion: 1,
  createdAt: new Date('2025-01-01T00:00:00Z'),
  updatedAt: new Date('2026-12-25T00:00:00Z'),
}

describe('POST /api/users/:userId/deactivate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.deactivateUser.mockResolvedValue(USER_ROW)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.deactivateUser).not.toHaveBeenCalled()
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.deactivateUser).not.toHaveBeenCalled()
  })

  it('操作者自身が無効化されている場合 401 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'admin', deactivatedAt: new Date('2026-01-01T00:00:00Z') })

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.deactivateUser).not.toHaveBeenCalled()
  })

  it('対象・組織・操作者を渡してユーザーを無効化する', async () => {
    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.deactivateUser).toHaveBeenCalledWith({
      targetUserId: 'user-2',
      organizationId: 'org-1',
      actorId: 'user-1',
    })
  })

  it('画面が使う項目だけを返す（内部の列は返さない）', async () => {
    const res = await POST(makeRequest(), mockCtx)

    expect(await res.json()).toEqual({
      user: {
        id: 'user-2',
        name: 'Bob',
        email: 'bob@example.com',
        role: 'member',
        deactivatedAt: '2026-12-25T00:00:00.000Z',
      },
    })
  })

  it('ユーザー ID が長すぎる場合 400 を返す', async () => {
    const res = await POST(makeRequest(), { params: Promise.resolve({ userId: 'x'.repeat(200) }) })

    expect(res.status).toBe(400)
    expect(mocks.deactivateUser).not.toHaveBeenCalled()
  })

  it('ユーザーが見つからない場合 404 を返す', async () => {
    const { UserServiceError } = await import('@seiton/db')
    mocks.deactivateUser.mockRejectedValue(new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND'))

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(404)
  })

  it('自分自身を無効化しようとした場合 400 と理由を返す', async () => {
    const { UserServiceError } = await import('@seiton/db')
    mocks.deactivateUser.mockRejectedValue(new UserServiceError('自分自身は無効化できません', 'SELF_DEACTIVATE'))

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '自分自身は無効化できません' })
  })

  it('処理するまでの間に操作者が権限を失っていた場合 403 と理由を返す', async () => {
    const { UserServiceError } = await import('@seiton/db')
    mocks.deactivateUser.mockRejectedValue(new UserServiceError('この操作を行う権限がありません', 'FORBIDDEN'))

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'この操作を行う権限がありません' })
  })

  it('想定外のエラーは握りつぶさない', async () => {
    mocks.deactivateUser.mockRejectedValue(new Error('db down'))

    await expect(POST(makeRequest(), mockCtx)).rejects.toThrow('db down')
  })
})
