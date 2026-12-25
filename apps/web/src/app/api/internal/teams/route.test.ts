import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  teamsFindMany: vi.fn(),
}))

// 絞り込み条件を「どの列をどの値で絞ったか」として検査できる形にする
vi.mock('drizzle-orm', () => ({
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      teams: { findMany: mocks.teamsFindMany },
    },
  },
  teams: { organizationId: 'organizationId', name: 'name' },
}))

import { GET } from './route'

const mockCtx = { params: Promise.resolve({}) }

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/teams', {
    headers: {
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      ...headers,
    },
  }) as unknown as NextRequest
}

describe('GET /api/internal/teams', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = {
      ...originalEnv,
      INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789',
      // Internal API が操作する組織は、リクエストではなくサーバー側の設定で決まる
      SLACK_ORGANIZATION_ID: 'org-1',
    }
    mocks.teamsFindMany.mockResolvedValue([])
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await GET(
      new Request('http://localhost/api/internal/teams') as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
    expect(mocks.teamsFindMany).not.toHaveBeenCalled()
  })

  it('Bearer トークンが不正な場合 401 を返す', async () => {
    const res = await GET(makeRequest({ authorization: 'Bearer wrong' }), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.teamsFindMany).not.toHaveBeenCalled()
  })

  it('別の組織を指定した呼び出しは 403 で拒否し、チームを検索しない', async () => {
    const res = await GET(makeRequest({ 'x-organization-id': 'org-victim' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.teamsFindMany).not.toHaveBeenCalled()
  })

  it('チーム一覧を id / name のみに絞って返す', async () => {
    mocks.teamsFindMany.mockResolvedValue([
      { id: 'team-1', name: 'Platform', description: 'internal', organizationId: 'org-1' },
      { id: 'team-2', name: 'SRE', description: null, organizationId: 'org-1' },
    ])

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toEqual([
      { id: 'team-1', name: 'Platform' },
      { id: 'team-2', name: 'SRE' },
    ])
  })

  it('サーバー側で設定された組織で絞り込んで検索する', async () => {
    await GET(makeRequest(), mockCtx)

    expect(mocks.teamsFindMany).toHaveBeenCalledTimes(1)
    expect(mocks.teamsFindMany.mock.calls[0]?.[0]?.where).toEqual({
      op: 'eq',
      column: 'organizationId',
      value: 'org-1',
    })
  })

  it('設定された組織が変われば、その組織で絞り込む', async () => {
    process.env['SLACK_ORGANIZATION_ID'] = 'org-2'

    await GET(makeRequest(), mockCtx)

    expect(mocks.teamsFindMany.mock.calls[0]?.[0]?.where).toEqual({
      op: 'eq',
      column: 'organizationId',
      value: 'org-2',
    })
  })
})
