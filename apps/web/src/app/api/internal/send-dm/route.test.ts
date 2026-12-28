import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  resolveSlackMember: vi.fn(),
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

vi.mock('@/lib/slack-members', () => ({
  resolveSlackMember: mocks.resolveSlackMember,
}))

import { POST } from './route'

const LOCATION = {
  id: 'loc-1',
  identifier: 'ghp_****abcd',
  path: 'my-org/my-repo',
  service: { id: 'lsvc-gh', name: 'GitHub' },
  organizationId: 'org-1',
  nhiLinks: [],
}

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/send-dm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      'x-slack-user-id': 'U12345',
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
    mocks.resolveSlackMember.mockResolvedValue({ userId: 'user-1', organizationId: 'org-1' })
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

  it.each([
    ['メンバーでない人', null],
    ['ほかの組織のメンバー', { userId: 'user-2', organizationId: 'org-2' }],
  ])('転送先が%sなら、DM を送らず 400 を返す', async (_label, target) => {
    mocks.resolveSlackMember.mockImplementation(async (id: string) =>
      id === 'U67890' ? target : { userId: 'user-1', organizationId: 'org-1' },
    )

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'TARGET_NOT_A_MEMBER' })
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('すでに紐付いている Location なら、DM を送らず 409 を返す', async () => {
    mocks.locationFindFirst.mockResolvedValue({ ...LOCATION, nhiLinks: [{ id: 'link-1' }] })

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'ALREADY_LINKED' })
    expect(mocks.postMessage).not.toHaveBeenCalled()
  })

  it('Slack API が失敗した場合 502 を返す', async () => {
    mocks.postMessage.mockRejectedValue(new Error('channel_not_found'))

    const res = await POST(makeRequest(validBody), mockCtx)

    expect(res.status).toBe(502)
  })
})
