import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), authenticateApiToken: vi.fn(), revokeApiToken: vi.fn() }))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'member' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  authenticateApiToken: mocks.authenticateApiToken,
  assertValidActor: vi.fn(),
  revokeApiToken: mocks.revokeApiToken,
  ApiTokenServiceError: class extends Error {},
}))

import { DELETE } from './route'

const ctx = { params: Promise.resolve({}) }
const request = (headers?: HeadersInit) =>
  new Request('http://localhost/api/me/token', { method: 'DELETE', headers }) as unknown as NextRequest

describe('DELETE /api/me/token', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['read', 'write'])('%s スコープのトークンで、そのトークン自身を失効する', async (scope) => {
    mocks.authenticateApiToken.mockResolvedValue({
      ok: true,
      token: { id: 'tok-1', organizationId: 'org-1', userId: 'user-1', name: 'laptop', scope, expiresAt: new Date() },
    })

    const res = await DELETE(request({ Authorization: `Bearer seiton_pat_${'a'.repeat(43)}` }), ctx)

    expect(res.status).toBe(200)
    expect(mocks.revokeApiToken).toHaveBeenCalledWith({
      tokenId: 'tok-1',
      organizationId: 'org-1',
      requesterRole: 'member',
      actor: { actorType: 'api_token', actorId: 'user-1', apiTokenId: 'tok-1' },
    })
  })

  it('ブラウザのセッションでは何も失効しない', async () => {
    mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })

    expect((await DELETE(request(), ctx)).status).toBe(400)
    expect(mocks.revokeApiToken).not.toHaveBeenCalled()
  })
})
