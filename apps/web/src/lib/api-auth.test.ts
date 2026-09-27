import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'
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
  organizations: { id: 'id' },
  users: { id: 'id' },
}))

vi.mock('drizzle-orm', () => ({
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
