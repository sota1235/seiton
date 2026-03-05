import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  addTeamMember: vi.fn(),
  removeTeamMember: vi.fn(),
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
  addTeamMember: mocks.addTeamMember,
  removeTeamMember: mocks.removeTeamMember,
  TeamServiceError: class TeamServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'TeamServiceError'
    }
  },
}))

import { POST, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }
const mockCtx = { params: Promise.resolve({ teamId: 'team-1' }) }

function makeRequest(method: string, body: unknown): NextRequest {
  return new Request('http://localhost/api/teams/team-1/members', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/teams/:teamId/members', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(401)
  })

  it('メンバーを追加して 201 を返す', async () => {
    mocks.addTeamMember.mockResolvedValue({ id: 'member-1', teamId: 'team-1', userId: 'user-2' })

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.member.userId).toBe('user-2')
  })

  it('既にメンバーの場合 409 を返す', async () => {
    const { TeamServiceError } = await import('@seiton/db')
    mocks.addTeamMember.mockRejectedValue(new TeamServiceError('Already member', 'ALREADY_MEMBER'))

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(409)
  })

  it('チームが見つからない場合 404 を返す', async () => {
    const { TeamServiceError } = await import('@seiton/db')
    mocks.addTeamMember.mockRejectedValue(new TeamServiceError('Not found', 'NOT_FOUND'))

    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(404)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await POST(makeRequest('POST', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(403)
  })
})

describe('DELETE /api/teams/:teamId/members', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(401)
  })

  it('メンバーを削除して success を返す', async () => {
    mocks.removeTeamMember.mockResolvedValue(undefined)

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it('チームが見つからない場合 404 を返す', async () => {
    const { TeamServiceError } = await import('@seiton/db')
    mocks.removeTeamMember.mockRejectedValue(new TeamServiceError('Not found', 'NOT_FOUND'))

    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(404)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await DELETE(makeRequest('DELETE', { userId: 'user-2' }), mockCtx)
    expect(res.status).toBe(403)
  })
})
