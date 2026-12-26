import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), authenticateApiToken: vi.fn() }))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1', name: 'Acme' }) },
      users: {
        findFirst: vi.fn(async ({ columns }: { columns: Record<string, true> }) =>
          columns['role'] ? { role: 'member' } : { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
        ),
      },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  authenticateApiToken: mocks.authenticateApiToken,
  assertValidActor: vi.fn(),
}))

import { GET } from './route'

const ctx = { params: Promise.resolve({}) }
const request = (headers?: HeadersInit) =>
  new Request('http://localhost/api/me', { headers }) as unknown as NextRequest

describe('GET /api/me', () => {
  beforeEach(() => vi.clearAllMocks())

  it('セッションの場合は authMethod が session で token は null', async () => {
    mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })

    const res = await GET(request(), ctx)

    expect(await res.json()).toEqual({
      user: { id: 'user-1', name: 'Alice', email: 'alice@example.com' },
      organization: { id: 'org-1', name: 'Acme' },
      role: 'member',
      authMethod: 'session',
      token: null,
    })
  })

  it('API トークンの場合はトークンの名前・スコープ・期限を返す', async () => {
    mocks.authenticateApiToken.mockResolvedValue({
      ok: true,
      token: {
        id: 'tok-1', organizationId: 'org-1', userId: 'user-1', name: 'laptop', scope: 'read',
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      },
    })

    const res = await GET(request({ Authorization: `Bearer seiton_pat_${'a'.repeat(43)}` }), ctx)

    expect(await res.json()).toMatchObject({
      authMethod: 'token',
      token: { id: 'tok-1', name: 'laptop', scope: 'read', expiresAt: '2027-01-01T00:00:00.000Z' },
    })
  })
})
