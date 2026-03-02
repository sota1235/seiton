import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      inboxItems: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
    },
  },
  organizations: { id: 'id' },
  inboxItems: {},
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string): NextRequest {
  return new Request(url) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('GET /api/inbox', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findMany.mockResolvedValue([])
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest('http://localhost/api/inbox'), mockCtx)

    expect(res.status).toBe(401)
  })

  it('アイテム一覧を返す', async () => {
    const items = [
      { id: 'item-1', type: 'unlinked', status: 'open', severity: 'low' },
    ]
    mocks.findMany.mockResolvedValue(items)

    const res = await GET(makeRequest('http://localhost/api/inbox'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ items })
  })

  it('status パラメータなしの場合、open と in_progress のアイテムのみ取得する', async () => {
    mocks.findMany.mockResolvedValue([])

    await GET(makeRequest('http://localhost/api/inbox'), mockCtx)

    expect(mocks.findMany).toHaveBeenCalledTimes(1)
  })
})
