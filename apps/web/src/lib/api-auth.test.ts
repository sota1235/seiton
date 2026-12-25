import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'
import { z } from 'zod'
import { withAuth, type AuthContext } from './api-auth'

const mockOrgFindFirst = vi.hoisted(() => vi.fn())
const mockUserFindFirst = vi.hoisted(() => vi.fn())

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
  organizations: { id: 'organizations.id' },
  users: { id: 'users.id', organizationId: 'users.organization_id' },
}))

vi.mock('drizzle-orm', () => ({
  and: (...conditions: unknown[]) => ({ op: 'and', conditions }),
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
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

  it('セッションを DB と照らし合わせられなかった場合は、401 ではなく 503 を返す', async () => {
    // サインインし直しても解決しないため、未認証（401）とは区別する
    mockAuth.mockResolvedValue({
      user: { id: '', organizationId: '', role: 'member' },
      error: 'SessionCheckUnavailable',
    } as any)

    const handler = vi.fn()
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({
      error: 'サインインの状態を確認できませんでした。しばらくしてからもう一度お試しください。',
    })
    expect(res.headers.get('Retry-After')).toBe('5')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(handler).not.toHaveBeenCalled()
    // 組織やユーザーを引きにいかない
    expect(mockOrgFindFirst).not.toHaveBeenCalled()
    expect(mockUserFindFirst).not.toHaveBeenCalled()
  })

  it.each([
    ['組織', () => mockOrgFindFirst.mockRejectedValue(new Error('connection refused'))],
    ['ユーザー', () => mockUserFindFirst.mockRejectedValue(new Error('connection refused'))],
  ])(
    'セッションの確認の直後に DB へ届かなくなり、%sを読めなかった場合も 503 を返す（500 にしない）',
    async (_label, failLookup) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      mockAuth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } } as any)
      failLookup()

      const handler = vi.fn()
      const res = await withAuth(handler)(makeRequest(), mockCtx)

      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({
        error: 'サインインの状態を確認できませんでした。しばらくしてからもう一度お試しください。',
      })
      expect(res.headers.get('Retry-After')).toBe('5')
      expect(handler).not.toHaveBeenCalled()
      expect(consoleError).toHaveBeenCalledTimes(1)
      consoleError.mockRestore()
    },
  )

  it('組織とユーザーは、セッションの組織 ID を条件にして読む', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } } as any)

    await withAuth(vi.fn().mockResolvedValue(new Response(null)))(makeRequest(), mockCtx)

    expect(mockOrgFindFirst.mock.calls[0]?.[0].where).toEqual({
      op: 'eq',
      column: 'organizations.id',
      value: 'org-1',
    })
    // 別の組織のユーザーの行を読んで、そのロールで通すことがないようにする
    expect(mockUserFindFirst.mock.calls[0]?.[0].where).toEqual({
      op: 'and',
      conditions: [
        { op: 'eq', column: 'users.id', value: 'user-1' },
        { op: 'eq', column: 'users.organization_id', value: 'org-1' },
      ],
    })
  })

  it('無効化されたユーザーの場合 401 を返す', async () => {
    mockAuth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'org-1', role: 'admin' },
    } as any)
    mockUserFindFirst.mockResolvedValue({ role: 'admin', deactivatedAt: new Date('2026-01-01T00:00:00Z') })

    const handler = vi.fn()
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Unauthorized' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('無効化されていないユーザー（deactivatedAt が null）は通す', async () => {
    mockAuth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'org-1', role: 'member' },
    } as any)
    mockUserFindFirst.mockResolvedValue({ role: 'member', deactivatedAt: null })

    const handler = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }))
    const wrapped = withAuth(handler)
    const res = await wrapped(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(handler).toHaveBeenCalledTimes(1)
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
