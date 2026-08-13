import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  locationFindFirst: vi.fn(),
  postMessage: vi.fn(),
  getSlackClient: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.locationFindFirst },
    },
  },
  identityLocations: {},
}))

vi.mock('@/lib/slack', () => ({ getSlackClient: mocks.getSlackClient }))

import { POST } from './route'

const LOCATION = {
  id: 'loc-1',
  identifier: 'ghp_****abcd',
  path: 'my-org/my-repo',
  service: { id: 'lsvc-gh', name: 'GitHub' },
  organizationId: 'org-1',
}

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/send-dm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      'x-organization-id': 'org-1',
      ...headers,
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

const validBody = {
  inboxItemId: 'inbox-1',
  locationId: 'loc-1',
  targetSlackUserId: 'U67890',
}

describe('POST /api/internal/send-dm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789' }
    mocks.getSlackClient.mockReturnValue({ chat: { postMessage: mocks.postMessage } })
    mocks.postMessage.mockResolvedValue({ ok: true })
    mocks.locationFindFirst.mockResolvedValue(LOCATION)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    process.env = originalEnv
    vi.restoreAllMocks()
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await POST(
      new Request('http://localhost/api/internal/send-dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validBody),
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('x-organization-id が無い場合 400 を返す', async () => {
    const res = await POST(
      new Request('http://localhost/api/internal/send-dm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
        },
        body: JSON.stringify(validBody),
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('バリデーションエラーの場合 400 を返す', async () => {
    const res = await POST(makeRequest({ inboxItemId: 'inbox-1' }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('Location が見つからない場合 404 を返す', async () => {
    mocks.locationFindFirst.mockResolvedValue(undefined)

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(404)
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('転送先ユーザーに enrichment 依頼 DM を送る', async () => {
    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.postMessage).toHaveBeenCalledTimes(1)

    const arg = mocks.postMessage.mock.calls[0]?.[0]
    expect(arg.channel).toBe('U67890')
    expect(Array.isArray(arg.blocks)).toBe(true)
    // 元の DM と同じアクションボタンが付いていること
    expect(JSON.stringify(arg.blocks)).toContain('enrichment_open_modal')
    expect(JSON.stringify(arg.blocks)).toContain('ghp_****abcd')
  })

  it('Location は organizationId で絞り込んで検索する', async () => {
    await POST(makeRequest(validBody), mockCtx)

    expect(mocks.locationFindFirst).toHaveBeenCalledTimes(1)
    expect(mocks.locationFindFirst.mock.calls[0]?.[0]).toHaveProperty('where')
  })

  it('Slack API が失敗した場合 502 を返す', async () => {
    mocks.postMessage.mockRejectedValue(new Error('channel_not_found'))

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(502)
  })
})
