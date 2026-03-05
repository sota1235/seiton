import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  updateTeam: vi.fn(),
  deleteTeam: vi.fn(),
  userFindFirst: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      teams: { findFirst: mocks.findFirst },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  teams: {
    id: 'id',
    organizationId: 'organizationId',
  },
  updateTeam: mocks.updateTeam,
  deleteTeam: mocks.deleteTeam,
  TeamServiceError: class TeamServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'TeamServiceError'
    }
  },
}))

import { GET, PATCH, DELETE } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }

function makeRequest(method = 'GET', body?: unknown): NextRequest {
  const opts: RequestInit = { method }
  if (body) {
    opts.headers = { 'Content-Type': 'application/json' }
    opts.body = JSON.stringify(body)
  }
  return new Request('http://localhost/api/teams/team-1', opts) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ teamId: 'team-1' }) }

describe('GET /api/teams/:teamId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeRequest(), mockCtx)
    expect(res.status).toBe(401)
  })

  it('チームが見つからない場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)
    const res = await GET(makeRequest(), mockCtx)
    expect(res.status).toBe(404)
  })

  it('チーム詳細をメンバー情報付きで返す', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'team-1',
      name: 'Platform',
      description: 'Platform team',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
      teamMembers: [
        {
          id: 'm-1',
          createdAt: '2024-01-01T00:00:00Z',
          user: { id: 'user-1', name: 'Taro', email: 'taro@example.com' },
        },
      ],
    })

    const res = await GET(makeRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.team.name).toBe('Platform')
    expect(body.team.members).toHaveLength(1)
    expect(body.team.members[0].name).toBe('Taro')
  })
})

describe('PATCH /api/teams/:teamId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('チームを更新して返す', async () => {
    mocks.updateTeam.mockResolvedValue({ id: 'team-1', name: 'Updated' })

    const res = await PATCH(makeRequest('PATCH', { name: 'Updated' }), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.team.name).toBe('Updated')
  })

  it('チームが見つからない場合 404 を返す', async () => {
    const { TeamServiceError } = await import('@seiton/db')
    mocks.updateTeam.mockRejectedValue(new TeamServiceError('Not found', 'NOT_FOUND'))

    const res = await PATCH(makeRequest('PATCH', { name: 'Updated' }), mockCtx)
    expect(res.status).toBe(404)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await PATCH(makeRequest('PATCH', { name: 'Updated' }), mockCtx)
    expect(res.status).toBe(403)
  })
})

describe('DELETE /api/teams/:teamId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('チームを削除して success を返す', async () => {
    mocks.deleteTeam.mockResolvedValue(undefined)

    const res = await DELETE(makeRequest('DELETE'), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
  })

  it('チームが見つからない場合 404 を返す', async () => {
    const { TeamServiceError } = await import('@seiton/db')
    mocks.deleteTeam.mockRejectedValue(new TeamServiceError('Not found', 'NOT_FOUND'))

    const res = await DELETE(makeRequest('DELETE'), mockCtx)
    expect(res.status).toBe(404)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await DELETE(makeRequest('DELETE'), mockCtx)
    expect(res.status).toBe(403)
  })
})
