import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  inboxFindFirst: vi.fn(),
  locationFindFirst: vi.fn(),
  update: vi.fn(),
  updateSet: vi.fn(),
  getSlackClient: vi.fn(),
  lookupSlackUserByEmail: vi.fn(),
  buildEnrichmentDmBlocks: vi.fn().mockReturnValue([]),
  postMessage: vi.fn().mockResolvedValue({ ok: true }),
}))

mocks.getSlackClient.mockReturnValue({ chat: { postMessage: mocks.postMessage } })
mocks.updateSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
mocks.update.mockReturnValue({ set: mocks.updateSet })

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      inboxItems: { findFirst: mocks.inboxFindFirst },
      identityLocations: { findFirst: mocks.locationFindFirst },
    },
    update: mocks.update,
  },
  and: vi.fn(),
  eq: vi.fn(),
  sql: vi.fn(),
  inboxItems: {},
  identityLocations: {},
}))

vi.mock('@/lib/slack', () => ({
  getSlackClient: mocks.getSlackClient,
  lookupSlackUserByEmail: mocks.lookupSlackUserByEmail,
}))

vi.mock('@/lib/slack-messages', () => ({
  buildEnrichmentDmBlocks: mocks.buildEnrichmentDmBlocks,
}))

import { POST } from './route'

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/internal/send-dm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: 'Bearer test-secret',
      'x-organization-id': 'org-1',
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('POST /api/internal/send-dm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret' }
    mocks.getSlackClient.mockReturnValue({ chat: { postMessage: mocks.postMessage } })
    mocks.updateSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await POST(
      new Request('http://localhost/api/internal/send-dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('inbox_item が見つからない場合 404 を返す', async () => {
    mocks.inboxFindFirst.mockResolvedValue(undefined)

    const res = await POST(
      makeRequest({ inboxItemId: 'inbox-999', targetSlackUserId: 'U12345' }),
      mockCtx,
    )

    expect(res.status).toBe(404)
  })

  it('DM を送信して inbox_items を更新する', async () => {
    mocks.inboxFindFirst.mockResolvedValue({
      id: 'inbox-1',
      locationId: 'loc-1',
      organizationId: 'org-1',
    })
    mocks.locationFindFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      integrationType: 'github',
      path: 'org/repo',
      integration: { displayName: 'GitHub App' },
    })

    const res = await POST(
      makeRequest({ inboxItemId: 'inbox-1', targetSlackUserId: 'U12345' }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
      }),
    )
    expect(mocks.update).toHaveBeenCalled()
  })
})
