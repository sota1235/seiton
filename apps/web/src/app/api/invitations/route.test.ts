import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => {
  class InvitationServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  }
  return {
    auth: vi.fn(),
    usersFindFirst: vi.fn(),
    listInvitations: vi.fn(),
    createInvitation: vi.fn(),
    cancelInvitation: vi.fn(),
    InvitationServiceError,
  }
})

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  assertValidActor: vi.fn(),
  InvitationServiceError: mocks.InvitationServiceError,
  listInvitations: mocks.listInvitations,
  createInvitation: mocks.createInvitation,
  cancelInvitation: mocks.cancelInvitation,
}))

import { DELETE } from './[invitationId]/route'
import { GET, POST } from './route'

const request = (init?: RequestInit) => new Request('http://localhost/api/invitations', init) as unknown as NextRequest
const get = () => GET(request(), { params: Promise.resolve({}) })
const post = (body: unknown) =>
  POST(request({ method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({}) })
const del = () => DELETE(request({ method: 'DELETE' }), { params: Promise.resolve({ invitationId: 'inv-1' }) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
  mocks.listInvitations.mockResolvedValue([])
  mocks.createInvitation.mockResolvedValue({ id: 'inv-1' })
})

describe('/api/invitations', () => {
  it('admin は、自分の組織への招待を見て、作り、取り消せる', async () => {
    expect((await get()).status).toBe(200)
    expect(mocks.listInvitations).toHaveBeenCalledWith('org-1')

    expect((await post({ email: ' a@example.com ', role: 'admin' })).status).toBe(201)
    expect(mocks.createInvitation).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', email: 'a@example.com', role: 'admin' }),
    )

    expect((await del()).status).toBe(204)
    expect(mocks.cancelInvitation).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', invitationId: 'inv-1' }),
    )
  })

  it('member は、一覧を見ることもできない', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    expect((await get()).status).toBe(403)
    expect((await post({ email: 'a@example.com', role: 'member' })).status).toBe(403)
    expect((await del()).status).toBe(403)
  })

  it.each([{ email: 'foo', role: 'member' }, { email: 'a@example.com', role: 'owner' }, { email: 'a@example.com' }])(
    '正しくない入力（%o）は 400',
    async (body) => {
      expect((await post(body)).status).toBe(400)
      expect(mocks.createInvitation).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['ALREADY_MEMBER', 409],
    ['ALREADY_INVITED', 409],
    ['UNAVAILABLE', 409],
    ['NOT_FOUND', 404],
  ])('%s は %d で理由を返す', async (code, status) => {
    mocks.cancelInvitation.mockRejectedValue(new mocks.InvitationServiceError('理由', code))
    const res = await del()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: '理由', code })
  })
})
