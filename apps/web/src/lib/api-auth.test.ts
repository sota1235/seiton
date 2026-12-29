import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import type { ApiTokenScope } from '@seiton/shared'
import { withAuth, type AuthContext } from './api-auth'

const mockOrgFindFirst = vi.hoisted(() => vi.fn())
const mockUserFindFirst = vi.hoisted(() => vi.fn())
const mockAuthenticateApiToken = vi.hoisted(() => vi.fn())

const mockLimitApiToken = vi.hoisted(() => vi.fn<(...args: unknown[]) => Response | null>(() => null))

vi.mock('./api-rate-limit', () => ({ limitApiToken: mockLimitApiToken }))

vi.mock('./auth', () => ({
  auth: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: mockOrgFindFirst },
      users: { findFirst: mockUserFindFirst },
    },
  },
  authenticateApiToken: mockAuthenticateApiToken,
  assertValidActor: vi.fn(),
  organizations: { id: 'id' },
  users: { id: 'id', organizationId: 'organizationId', removedAt: 'users.removed_at' },
}))

vi.mock('drizzle-orm', () => ({
  isNull: vi.fn((col: unknown) => ({ isNull: col })),
  and: vi.fn((...conditions: unknown[]) => conditions),
  eq: vi.fn((_col: unknown, val: unknown) => val),
}))

import { auth } from './auth'

const mockAuth = vi.mocked(auth)

function makeRequest(): NextRequest {
  return new Request('http://localhost/api/test') as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('withAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockOrgFindFirst.mockResolvedValue({ id: 'org-1' })
    mockUserFindFirst.mockResolvedValue({ role: 'member' })
  })

  it('セッションがない場合 401 を返す', async () => {
    mockAuth.mockResolvedValue(null as any)

    const handler = vi.fn()
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body).toEqual({ error: 'Unauthorized' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('organizationId がない場合 401 を返す', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'user-1' } } as any)

    const handler = vi.fn()
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(handler).not.toHaveBeenCalled()
  })

  it('userId がない場合 401 を返す', async () => {
    mockAuth.mockResolvedValue({ user: { organizationId: 'org-1' } } as any)

    const handler = vi.fn()
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(handler).not.toHaveBeenCalled()
  })

  it('organizationId が DB に存在しない場合 401 を返す', async () => {
    mockAuth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'deleted-org' },
    } as any)
    mockOrgFindFirst.mockResolvedValue(undefined)

    const handler = vi.fn()
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toContain('Organization not found')
    expect(handler).not.toHaveBeenCalled()
  })

  it('userId が DB に存在しない場合 401 を返す', async () => {
    mockAuth.mockResolvedValue({
      user: { id: 'deleted-user', organizationId: 'org-1' },
    } as any)
    mockUserFindFirst.mockResolvedValue(undefined)

    const handler = vi.fn()
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toContain('User not found')
    expect(handler).not.toHaveBeenCalled()
  })

  it('認証済みの場合はハンドラを organizationId / userId / role 付きで呼び出す', async () => {
    mockAuth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'org-1', role: 'admin' },
    } as any)
    mockUserFindFirst.mockResolvedValue({ role: 'admin' })

    const handler = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }))
    const wrapped = withAuth(handler)
    const req = makeRequest()
    await wrapped(req, mockCtx)

    expect(handler).toHaveBeenCalledWith(req, mockCtx, {
      organizationId: 'org-1',
      userId: 'user-1',
      role: 'admin',
      actor: { actorType: 'user', actorId: 'user-1' },
      token: null,
    } satisfies AuthContext)
  })

  it('role は DB から取得した値を使用する（セッションの値ではない）', async () => {
    mockAuth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'org-1', role: 'member' },
    } as any)
    mockUserFindFirst.mockResolvedValue({ role: 'admin' })

    const handler = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }))
    const wrapped = withAuth(handler)
    await wrapped(makeRequest(), mockCtx)

    expect(handler).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ role: 'admin' }),
    )
  })

  it('ハンドラのレスポンスをそのまま返す', async () => {
    mockAuth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'org-1' },
    } as any)

    const expected = new Response(JSON.stringify({ ok: true }), { status: 200 })
    const handler = vi.fn().mockResolvedValue(expected)
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res).toBe(expected)
  })
})

describe('withAuth（options 付き）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockOrgFindFirst.mockResolvedValue({ id: 'org-1' })
    mockAuth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } } as any)
  })

  it('認証に失敗した場合は権限チェックやハンドラに進まない', async () => {
    mockAuth.mockResolvedValue(null as any)
    const handler = vi.fn()

    const res = await withAuth({ permission: ['team', 'create'] }, handler)(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(handler).not.toHaveBeenCalled()
  })

  it('permission を満たさない role には 403 を返し、params の検証より先に判定する', async () => {
    mockUserFindFirst.mockResolvedValue({ role: 'member' })
    const handler = vi.fn()

    const res = await withAuth(
      { permission: ['team', 'create'], params: z.object({ id: z.string().min(1) }) },
      handler,
    )(makeRequest(), { params: Promise.resolve({ id: '' }) })

    expect(res.status).toBe(403)
    expect(handler).not.toHaveBeenCalled()
  })

  it('permission を満たす role では検証済みの params / body と認証コンテキストをハンドラへ渡す', async () => {
    mockUserFindFirst.mockResolvedValue({ role: 'admin' })
    const handler = vi.fn().mockResolvedValue(new Response('ok'))
    const req = new Request('http://localhost/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Team' }),
    }) as unknown as NextRequest

    await withAuth(
      {
        permission: ['team', 'create'],
        params: z.object({ id: z.string() }),
        body: z.object({ name: z.string() }),
      },
      handler,
    )(req, { params: Promise.resolve({ id: 'team-1' }) })

    expect(handler).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      role: 'admin',
      actor: { actorType: 'user', actorId: 'user-1' },
      token: null,
      req,
      params: { id: 'team-1' },
      body: { name: 'Team' },
    })
  })

  it('permission 未指定なら role に関わらずハンドラを呼ぶ', async () => {
    mockUserFindFirst.mockResolvedValue({ role: 'member' })
    const handler = vi.fn().mockResolvedValue(new Response('ok'))

    const res = await withAuth({}, handler)(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', userId: 'user-1', role: 'member' }),
    )
  })
})

describe('withAuth（API トークン）', () => {
  const VALUE = `seiton_pat_${'a'.repeat(43)}`
  const expiresAt = new Date('2027-01-01T00:00:00Z')

  function tokenRequest(method = 'GET'): NextRequest {
    return new Request('http://localhost/api/test', {
      method,
      headers: { Authorization: `Bearer ${VALUE}` },
    }) as unknown as NextRequest
  }

  function mockToken(scope: ApiTokenScope) {
    mockAuthenticateApiToken.mockResolvedValue({
      ok: true,
      token: { id: 'tok-1', organizationId: 'org-1', userId: 'user-1', name: 'laptop', scope, expiresAt },
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockOrgFindFirst.mockResolvedValue({ id: 'org-1' })
    mockUserFindFirst.mockResolvedValue({ role: 'member' })
    // トークンがあるときにセッションへフォールバックしないことを確かめるため、有効なセッションを置いておく
    mockAuth.mockResolvedValue({ user: { id: 'other', organizationId: 'other-org' } } as any)
  })

  it('トークンの所有者として、DB の最新ロールと api_token の actor を渡す', async () => {
    mockToken('write')
    const handler = vi.fn().mockResolvedValue(new Response('ok'))
    const req = tokenRequest('POST')
    await withAuth(handler)(req, mockCtx)

    expect(mockAuthenticateApiToken).toHaveBeenCalledWith(VALUE)
    expect(handler).toHaveBeenCalledWith(req, mockCtx, {
      organizationId: 'org-1',
      userId: 'user-1',
      role: 'member',
      actor: { actorType: 'api_token', actorId: 'user-1', apiTokenId: 'tok-1' },
      token: { id: 'tok-1', name: 'laptop', scope: 'write', expiresAt },
    } satisfies AuthContext)
    expect(mockAuth).not.toHaveBeenCalled()
  })

  it('トークンの組織に所属するユーザーとして引けなければ 401', async () => {
    mockToken('write')
    mockUserFindFirst.mockResolvedValue(undefined)
    const handler = vi.fn()
    const res = await withAuth(handler)(tokenRequest(), mockCtx)

    expect(mockUserFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: ['user-1', 'org-1', { isNull: 'users.removed_at' }] }))
    expect(res.status).toBe(401)
    expect(handler).not.toHaveBeenCalled()
  })

  it.each(['TOKEN_INVALID', 'TOKEN_EXPIRED', 'TOKEN_REVOKED'])(
    '%s なら、有効なセッションがあっても 401 と code を返す',
    async (code) => {
      mockAuthenticateApiToken.mockResolvedValue({ ok: false, code })
      const handler = vi.fn()
      const res = await withAuth(handler)(tokenRequest(), mockCtx)

      expect(res.status).toBe(401)
      expect(await res.json()).toMatchObject({ code })
      expect(handler).not.toHaveBeenCalled()
    },
  )

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('read スコープの %s は 403 TOKEN_SCOPE', async (method) => {
    mockToken('read')
    const handler = vi.fn()
    const res = await withAuth(handler)(tokenRequest(method), mockCtx)

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'TOKEN_SCOPE' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('read スコープでも GET は通す', async () => {
    mockToken('read')
    const handler = vi.fn().mockResolvedValue(new Response('ok'))
    const res = await withAuth(handler)(tokenRequest(), mockCtx)

    expect(res.status).toBe(200)
  })

  it.each(['GET', 'POST'])('leak_import スコープは、許可していないルートの %s を 403 TOKEN_SCOPE で拒否する', async (method) => {
    mockToken('leak_import')
    const handler = vi.fn()
    for (const route of [withAuth(handler), withAuth({}, handler)]) {
      const res = await route(tokenRequest(method), mockCtx)
      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ code: 'TOKEN_SCOPE' })
    }
    expect(handler).not.toHaveBeenCalled()
  })

  it('leak_import スコープは、許可したルートだけを呼べる。ロールの権限は超えられない', async () => {
    mockToken('leak_import')
    const handler = vi.fn().mockResolvedValue(new Response('ok'))
    const options = { tokenScope: 'leak_import' } as const
    expect((await withAuth(options, handler)(tokenRequest('POST'), mockCtx)).status).toBe(200)

    const res = await withAuth({ ...options, permission: ['settings', 'create'] }, handler)(tokenRequest('POST'), mockCtx)
    expect(res.status).toBe(403)
    expect(handler).toHaveBeenCalledOnce()
  })

  it('tokenScope を指定したルートでも、read スコープでは変更できない', async () => {
    mockToken('read')
    const res = await withAuth({ tokenScope: 'leak_import' }, vi.fn())(tokenRequest('POST'), mockCtx)
    expect(res.status).toBe(403)
  })

  it('write スコープでもロールの権限は超えられない', async () => {
    mockToken('write')
    const handler = vi.fn()
    const res = await withAuth({ permission: ['settings', 'create'] }, handler)(tokenRequest('POST'), mockCtx)

    expect(res.status).toBe(403)
    expect(handler).not.toHaveBeenCalled()
  })

  it('回数の上限を超えたトークンは、ハンドラを呼ばずに 429 を返す', async () => {
    mockToken('write')
    mockLimitApiToken.mockReturnValueOnce(new NextResponse(null, { status: 429 }))
    const handler = vi.fn()
    const res = await withAuth(handler)(tokenRequest(), mockCtx)

    expect(res.status).toBe(429)
    expect(handler).not.toHaveBeenCalled()
  })

  it('sessionOnly のルートは write スコープでも 403 TOKEN_NOT_ALLOWED', async () => {
    mockToken('write')
    const handler = vi.fn()
    const res = await withAuth({ sessionOnly: true }, handler)(tokenRequest(), mockCtx)

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'TOKEN_NOT_ALLOWED' })
    expect(handler).not.toHaveBeenCalled()
  })
})
