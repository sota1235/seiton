import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  authenticateApiToken: vi.fn(),
  createApiToken: vi.fn(),
  listApiTokens: vi.fn(),
  revokeApiToken: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => {
  class ApiTokenServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  }
  return {
    db: {
      query: {
        organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
        users: { findFirst: mocks.usersFindFirst },
      },
    },
    organizations: { id: 'id' },
    users: { id: 'id' },
    assertValidActor: vi.fn(),
    authenticateApiToken: mocks.authenticateApiToken,
    createApiToken: mocks.createApiToken,
    listApiTokens: mocks.listApiTokens,
    revokeApiToken: mocks.revokeApiToken,
    ApiTokenServiceError,
  }
})

import { ApiTokenServiceError } from '@seiton/db'
import { GET, POST } from './route'
import { DELETE } from './[tokenId]/route'

const URL_BASE = 'http://localhost/api/settings/api-tokens'
const ctx = { params: Promise.resolve({ tokenId: 'tok-1' }) }
const actor = { actorType: 'user', actorId: 'user-1' }

function request(url = URL_BASE, init?: RequestInit): NextRequest {
  return new Request(url, init) as unknown as NextRequest
}
const post = (body: unknown) => POST(request(URL_BASE, { method: 'POST', body: JSON.stringify(body) }), ctx)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
  mocks.listApiTokens.mockResolvedValue([])
})

describe('GET /api/settings/api-tokens', () => {
  it('既定では自分のトークンだけを返す', async () => {
    await GET(request(), ctx)
    expect(mocks.listApiTokens).toHaveBeenCalledWith({ organizationId: 'org-1', userId: 'user-1' })
  })

  it('member の all=true は 403', async () => {
    const res = await GET(request(`${URL_BASE}?all=true`), ctx)
    expect(res.status).toBe(403)
    expect(mocks.listApiTokens).not.toHaveBeenCalled()
  })

  it('admin の all=true は組織内の全件を返す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
    await GET(request(`${URL_BASE}?all=true`), ctx)
    expect(mocks.listApiTokens).toHaveBeenCalledWith({ organizationId: 'org-1' })
  })
})

describe('POST /api/settings/api-tokens', () => {
  it('発行した値を 1 回だけ返し、キャッシュさせない', async () => {
    mocks.createApiToken.mockResolvedValue({ token: { id: 'tok-1' }, value: 'seiton_pat_x' })

    const res = await post({ name: ' laptop ', scope: 'read', expiresInDays: 90 })

    expect(res.status).toBe(201)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ token: { id: 'tok-1' }, value: 'seiton_pat_x' })
    expect(mocks.createApiToken).toHaveBeenCalledWith({
      organizationId: 'org-1', actor, name: 'laptop', scope: 'read', expiresInDays: 90,
    })
  })

  it.each([
    { name: ' ', scope: 'read', expiresInDays: 90 },
    { name: 'a'.repeat(101), scope: 'read', expiresInDays: 90 },
    { name: 'x', scope: 'admin', expiresInDays: 90 },
    { name: 'x', scope: 'read', expiresInDays: 0 },
    { name: 'x', scope: 'read', expiresInDays: 366 },
    { name: 'x', scope: 'read' },
  ])('不正な入力は 400（%j）', async (body) => {
    expect((await post(body)).status).toBe(400)
    expect(mocks.createApiToken).not.toHaveBeenCalled()
  })

  it('上限に達していたら 409', async () => {
    mocks.createApiToken.mockRejectedValue(new ApiTokenServiceError('上限', 'LIMIT_EXCEEDED'))
    expect((await post({ name: 'x', scope: 'read', expiresInDays: 90 })).status).toBe(409)
  })

  it('write スコープの API トークンでも新しいトークンは発行できない', async () => {
    mocks.authenticateApiToken.mockResolvedValue({
      ok: true,
      token: { id: 't', organizationId: 'org-1', userId: 'user-1', name: 'x', scope: 'write', expiresAt: new Date() },
    })
    const res = await POST(
      request(URL_BASE, {
        method: 'POST',
        headers: { Authorization: `Bearer seiton_pat_${'a'.repeat(43)}` },
        body: JSON.stringify({ name: 'x', scope: 'write', expiresInDays: 90 }),
      }),
      ctx,
    )
    expect(res.status).toBe(403)
    expect(mocks.createApiToken).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/settings/api-tokens/:id', () => {
  it('操作者のロールを渡して失効する', async () => {
    const res = await DELETE(request(`${URL_BASE}/tok-1`, { method: 'DELETE' }), ctx)
    expect(res.status).toBe(200)
    expect(mocks.revokeApiToken).toHaveBeenCalledWith({
      tokenId: 'tok-1', organizationId: 'org-1', requesterRole: 'member', actor,
    })
  })

  it('見つからなければ 404', async () => {
    mocks.revokeApiToken.mockRejectedValue(new ApiTokenServiceError('なし', 'NOT_FOUND'))
    const res = await DELETE(request(`${URL_BASE}/tok-1`, { method: 'DELETE' }), ctx)
    expect(res.status).toBe(404)
  })
})
