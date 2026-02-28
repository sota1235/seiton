import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  inboxFindFirst: vi.fn(),
  update: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  updateReturning: vi.fn(),
}))

mocks.updateReturning.mockResolvedValue([{ id: 'inbox-1', status: 'snoozed' }])
mocks.updateWhere.mockReturnValue({ returning: mocks.updateReturning })
mocks.updateSet.mockReturnValue({ where: mocks.updateWhere })
mocks.update.mockReturnValue({ set: mocks.updateSet })

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      inboxItems: { findFirst: mocks.inboxFindFirst },
    },
    update: mocks.update,
  },
  inboxItems: {},
}))

import { POST } from './route'

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/internal/inbox/inbox-1/snooze', {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-secret',
      'x-organization-id': 'org-1',
    },
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ id: 'inbox-1' }) }

describe('POST /api/internal/inbox/:id/snooze', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret' }
    mocks.updateReturning.mockResolvedValue([{ id: 'inbox-1', status: 'snoozed' }])
    mocks.updateWhere.mockReturnValue({ returning: mocks.updateReturning })
    mocks.updateSet.mockReturnValue({ where: mocks.updateWhere })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await POST(
      new Request('http://localhost/api/internal/inbox/inbox-1/snooze', {
        method: 'POST',
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('Inbox アイテムが見つからない場合 404 を返す', async () => {
    mocks.inboxFindFirst.mockResolvedValue(undefined)

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(404)
  })

  it('Inbox アイテムを snoozed に更新する', async () => {
    mocks.inboxFindFirst.mockResolvedValue({
      id: 'inbox-1',
      organizationId: 'org-1',
    })

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.update).toHaveBeenCalled()
  })
})
