import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  updateSet: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning: vi.fn() }) }),
  update: vi.fn(),
}))

mocks.update.mockReturnValue({ set: mocks.updateSet })

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      inboxItems: { findFirst: mocks.findFirst },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
    },
    update: mocks.update,
  },
  organizations: { id: 'id' },
  inboxItems: {},
}))

import { PATCH } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/inbox/item-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('PATCH /api/inbox/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const ctx = { params: Promise.resolve({ id: 'item-1' }) }
    const res = await PATCH(makeRequest({ status: 'resolved' }), ctx)

    expect(res.status).toBe(401)
  })

  it('存在しないアイテムの場合 404 を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const ctx = { params: Promise.resolve({ id: 'item-1' }) }
    const res = await PATCH(makeRequest({ status: 'resolved' }), ctx)

    expect(res.status).toBe(404)
  })

  it('不正なステータスの場合 400 を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'item-1', organizationId: 'org-1' })

    const ctx = { params: Promise.resolve({ id: 'item-1' }) }
    const res = await PATCH(makeRequest({ status: 'invalid_status' }), ctx)

    expect(res.status).toBe(400)
  })

  it('resolved にした場合、resolvedAt と resolvedBy が設定される', async () => {
    const existingItem = { id: 'item-1', organizationId: 'org-1', status: 'open' }
    mocks.findFirst.mockResolvedValue(existingItem)

    const returningMock = vi.fn().mockResolvedValue([{ ...existingItem, status: 'resolved' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })

    const ctx = { params: Promise.resolve({ id: 'item-1' }) }
    await PATCH(makeRequest({ status: 'resolved' }), ctx)

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'resolved',
        resolvedAt: expect.any(Date),
        resolvedBy: 'user-1',
      }),
    )
  })
})
