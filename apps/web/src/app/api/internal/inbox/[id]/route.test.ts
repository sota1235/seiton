import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  inboxFindFirst: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      inboxItems: { findFirst: mocks.inboxFindFirst },
    },
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            then: vi.fn(),
          }),
        }),
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            then: vi.fn(),
          }),
        }),
      }),
    }),
  },
  inboxItems: {},
  risks: {},
  policies: {},
  identityLocations: {},
  integrations: {},
  identitySubstances: {},
  users: {},
}))

import { GET } from './route'

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/inbox/inbox-1', {
    headers: {
      authorization: 'Bearer test-secret',
      'x-organization-id': 'org-1',
      ...headers,
    },
  }) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({ id: 'inbox-1' }) }

describe('GET /api/internal/inbox/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await GET(
      new Request('http://localhost/api/internal/inbox/inbox-1') as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('Inbox アイテムが見つからない場合 404 を返す', async () => {
    mocks.inboxFindFirst.mockResolvedValue(undefined)

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(404)
  })

  it('Inbox アイテムの詳細を返す', async () => {
    mocks.inboxFindFirst.mockResolvedValue({
      id: 'inbox-1',
      organizationId: 'org-1',
      type: 'risk',
      status: 'open',
      severity: 'high',
      title: 'Test risk',
      description: 'Test description',
      locationId: null,
      substanceId: null,
      riskId: null,
    })

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.id).toBe('inbox-1')
    expect(body.type).toBe('risk')
    expect(body.location).toBe(null)
    expect(body.risk).toBe(null)
    expect(body.substance).toBe(null)
  })
})
