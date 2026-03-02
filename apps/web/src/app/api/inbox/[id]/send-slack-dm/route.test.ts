import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  inboxFindFirst: vi.fn(),
  locationFindFirst: vi.fn(),
  update: vi.fn(),
  updateSet: vi.fn(),
  lookupSlackUserByEmail: vi.fn(),
  getSlackClient: vi.fn(),
  buildEnrichmentDmBlocks: vi.fn().mockReturnValue([]),
  postMessage: vi.fn().mockResolvedValue({ ok: true }),
}))

mocks.getSlackClient.mockReturnValue({ chat: { postMessage: mocks.postMessage } })
mocks.updateSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
mocks.update.mockReturnValue({ set: mocks.updateSet })

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      inboxItems: { findFirst: mocks.inboxFindFirst },
      identityLocations: { findFirst: mocks.locationFindFirst },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
    },
    update: mocks.update,
  },
  and: vi.fn(),
  eq: vi.fn(),
  organizations: { id: 'id' },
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

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/inbox/inbox-1/send-slack-dm', {
    method: 'POST',
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ id: 'inbox-1' }) }

describe('POST /api/inbox/:id/send-slack-dm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.getSlackClient.mockReturnValue({ chat: { postMessage: mocks.postMessage } })
    mocks.updateSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
  })

  it('inbox_item が見つからない場合 404 を返す', async () => {
    mocks.inboxFindFirst.mockResolvedValue(undefined)

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(404)
  })

  it('setter_email がない場合 400 を返す', async () => {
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
      setterEmail: null,
      integration: { displayName: 'GitHub App' },
    })

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain('setter_email')
  })

  it('Slack ユーザーが見つからない場合 400 を返す', async () => {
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
      setterEmail: 'user@example.com',
      integration: { displayName: 'GitHub App' },
    })
    mocks.lookupSlackUserByEmail.mockResolvedValue(null)

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toContain('Slack')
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
      setterEmail: 'user@example.com',
      integration: { displayName: 'GitHub App' },
    })
    mocks.lookupSlackUserByEmail.mockResolvedValue('U12345')

    const res = await POST(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
      }),
    )
    expect(mocks.update).toHaveBeenCalled()
  })
})
