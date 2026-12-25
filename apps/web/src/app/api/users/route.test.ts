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
  users: { id: 'id', organizationId: 'organizationId', name: 'name', deactivatedAt: 'deactivatedAt' },
}))

// 検索条件を「どの行が返るか」で確かめられるよう、行に対する述語に置き換える
vi.mock('drizzle-orm', () => ({
  eq: (column: string, value: unknown) => (row: Record<string, unknown>) => row[column] === value,
  and:
    (...predicates: Array<(row: Record<string, unknown>) => boolean>) =>
    (row: Record<string, unknown>) =>
      predicates.every((predicate) => predicate(row)),
  isNull: (column: string) => (row: Record<string, unknown>) => (row[column] ?? null) === null,
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({}) }

function makeRequest(query = ''): NextRequest {
  return new Request(`http://localhost/api/users${query}`) as unknown as NextRequest
}

/** GET が findMany に渡した検索条件で、行が返るかどうか */
function listed(row: Record<string, unknown>): boolean {
  const where = mocks.usersFindMany.mock.calls[0]?.[0].where as (row: Record<string, unknown>) => boolean
  return where(row)
}

const ACTIVE_ROW = { id: 'user-2', organizationId: 'org-1', deactivatedAt: null }
const DEACTIVATED_ROW = { id: 'user-3', organizationId: 'org-1', deactivatedAt: new Date('2026-01-01T00:00:00Z') }
const OTHER_ORG_ROW = { id: 'user-9', organizationId: 'org-2', deactivatedAt: null }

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

  it('自組織のユーザーだけを検索する', async () => {
    await GET(makeRequest(), mockCtx)

    expect(mocks.usersFindMany).toHaveBeenCalledTimes(1)
    expect(listed(ACTIVE_ROW)).toBe(true)
    expect(listed(OTHER_ORG_ROW)).toBe(false)
  })

  it('既定では無効化されたユーザーを返さない（管理者・メンバーの選択肢に出さない）', async () => {
    await GET(makeRequest(), mockCtx)

    expect(listed(ACTIVE_ROW)).toBe(true)
    expect(listed(DEACTIVATED_ROW)).toBe(false)
  })

  it('includeDeactivated=true を付けると、無効化されたユーザーも返す', async () => {
    await GET(makeRequest('?includeDeactivated=true'), mockCtx)

    expect(listed(ACTIVE_ROW)).toBe(true)
    expect(listed(DEACTIVATED_ROW)).toBe(true)
    // 他の組織のユーザーは、どちらの場合も返さない
    expect(listed(OTHER_ORG_ROW)).toBe(false)
    expect(listed({ ...OTHER_ORG_ROW, deactivatedAt: new Date() })).toBe(false)
  })

  it.each(['?includeDeactivated=false', '?includeDeactivated=1', '?includeDeactivated=', '?includedeactivated=true'])(
    '%s では無効化されたユーザーを返さない',
    async (query) => {
      await GET(makeRequest(query), mockCtx)

      expect(listed(DEACTIVATED_ROW)).toBe(false)
    },
  )

  it('各ユーザーの無効化した時刻を返す（有効なユーザーは null）', async () => {
    mocks.usersFindMany.mockResolvedValue([
      {
        id: 'user-2',
        name: 'Bob',
        email: 'bob@example.com',
        role: 'member',
        deactivatedAt: null,
        createdAt: new Date('2025-01-02T00:00:00Z'),
        teamMembers: [],
      },
      {
        id: 'user-3',
        name: 'Carol',
        email: 'carol@example.com',
        role: 'admin',
        deactivatedAt: new Date('2026-01-01T00:00:00Z'),
        sessionVersion: 3,
        createdAt: new Date('2025-01-03T00:00:00Z'),
        teamMembers: [],
      },
    ])

    const res = await GET(makeRequest('?includeDeactivated=true'), mockCtx)

    const body = await res.json()
    expect(body.items[0].deactivatedAt).toBeNull()
    expect(body.items[1].deactivatedAt).toBe('2026-01-01T00:00:00.000Z')
    // 内部の列は返さない
    expect(body.items[1]).not.toHaveProperty('sessionVersion')
  })
})
