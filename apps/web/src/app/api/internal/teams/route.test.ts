import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  resolveSlackMember: vi.fn(),
  teamsFindMany: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      teams: { findMany: mocks.teamsFindMany },
    },
  },
  teams: { organizationId: 'organizationId', name: 'name' },
}))

vi.mock('@/lib/slack-members', () => ({
  resolveSlackMember: mocks.resolveSlackMember,
}))

import { GET } from './route'

const mockCtx = { params: Promise.resolve({}) }

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/teams', {
    headers: {
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      'x-slack-user-id': 'U12345',
      ...headers,
    },
  }) as unknown as NextRequest
}

describe('GET /api/internal/teams', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveSlackMember.mockResolvedValue({ userId: 'user-1', organizationId: 'org-1' })
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789' }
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

  it('organizationId で絞り込んで検索する', async () => {
    await GET(makeRequest(), mockCtx)

    expect(mocks.teamsFindMany).toHaveBeenCalledTimes(1)
    expect(mocks.teamsFindMany.mock.calls[0]?.[0]).toHaveProperty('where')
  })
})
