import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
  createTeam: vi.fn(),
  userFindFirst: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      teams: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  teams: {
    organizationId: 'organizationId',
    name: 'name',
  },
  createTeam: mocks.createTeam,
  TeamServiceError: class TeamServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'TeamServiceError'
    }
  },
}))

import { GET, POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'member' } }
const mockCtx = { params: Promise.resolve({}) }

function makeGetRequest(): NextRequest {
  return new Request('http://localhost/api/teams') as unknown as NextRequest
}

function makePostRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/teams', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('GET /api/teams', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeGetRequest(), mockCtx)
    expect(res.status).toBe(401)
  })

  it('チーム一覧を返す', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'team-1',
        name: 'Platform',
        description: 'Platform team',
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ])

    const res = await GET(makeGetRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toHaveLength(1)
    expect(body.items[0].name).toBe('Platform')
    expect(body.items[0].memberCount).toBeUndefined()
  })
})

describe('POST /api/teams', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await POST(makePostRequest({ name: 'Test' }), mockCtx)
    expect(res.status).toBe(401)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makePostRequest({ name: '' }), mockCtx)
    expect(res.status).toBe(400)
  })

  it('チームを作成して 201 を返す', async () => {
    mocks.createTeam.mockResolvedValue({
      id: 'team-1',
      name: 'New Team',
      description: null,
      organizationId: 'org-1',
    })

    const res = await POST(makePostRequest({ name: 'New Team' }), mockCtx)
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.team.name).toBe('New Team')
  })

  it('重複名の場合 409 を返す', async () => {
    const { TeamServiceError } = await import('@seiton/db')
    mocks.createTeam.mockRejectedValue(new TeamServiceError('重複', 'DUPLICATE_NAME'))

    const res = await POST(makePostRequest({ name: 'Existing' }), mockCtx)
    expect(res.status).toBe(409)
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    const res = await POST(makePostRequest({ name: 'New Team' }), mockCtx)
    expect(res.status).toBe(403)
  })
})
