import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  usersFindMany: vi.fn(),
  organizationsFindFirst: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: mocks.organizationsFindFirst },
      users: { findFirst: mocks.usersFindFirst, findMany: mocks.usersFindMany },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id', organizationId: 'organizationId', name: 'name' },
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({}) }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/users') as unknown as NextRequest
}

describe('GET /api/users', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.organizationsFindFirst.mockResolvedValue({ id: 'org-1' })
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.usersFindMany.mockResolvedValue([])
  })

  it('未認証の場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.usersFindMany).not.toHaveBeenCalled()
  })

  it('セッションの organization が DB に無い場合 401 を返す', async () => {
    mocks.organizationsFindFirst.mockResolvedValue(undefined)

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.usersFindMany).not.toHaveBeenCalled()
  })

  it('自組織のユーザー一覧を所属チーム付きで返す', async () => {
    mocks.usersFindMany.mockResolvedValue([
      {
        id: 'user-1',
        name: 'Alice',
        email: 'alice@example.com',
        role: 'admin',
        createdAt: new Date('2025-01-01T00:00:00Z'),
        teamMembers: [{ team: { id: 'team-1', name: 'Platform' } }],
      },
      {
        id: 'user-2',
        name: 'Bob',
        email: 'bob@example.com',
        role: 'member',
        createdAt: new Date('2025-01-02T00:00:00Z'),
        teamMembers: [],
      },
    ])

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toHaveLength(2)
    expect(body.items[0]).toMatchObject({
      id: 'user-1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'admin',
      teams: [{ id: 'team-1', name: 'Platform' }],
    })
    expect(body.items[1].teams).toEqual([])
  })

  it('レスポンスに現在のユーザー ID とロールを含める', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })

    const res = await GET(makeRequest(), mockCtx)

    const body = await res.json()
    expect(body.currentUserId).toBe('user-1')
    expect(body.currentUserRole).toBe('member')
  })

  it('organizationId で絞り込んで検索する', async () => {
    await GET(makeRequest(), mockCtx)

    expect(mocks.usersFindMany).toHaveBeenCalledTimes(1)
    expect(mocks.usersFindMany.mock.calls[0]?.[0]).toHaveProperty('where')
  })
})
