import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), usersFindFirst: vi.fn() }))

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
}))

import { NextResponse } from 'next/server'
import { createUserMembershipRoutes } from './user-membership-routes'

const add = vi.fn()
const remove = vi.fn()
const routes = createUserMembershipRoutes({
  paramKey: 'thingId',
  permission: ['team', 'manage_members'],
  mapError: (err) =>
    err instanceof RangeError ? NextResponse.json({ error: err.message }, { status: 409 }) : null,
  createdKey: 'member',
  add,
  remove,
})

const ctx = { params: Promise.resolve({ thingId: 'thing-1' }) }
const makeRequest = (method: string, body: unknown) =>
  new Request('http://localhost/api/things/thing-1/members', {
    method,
    body: JSON.stringify(body),
  }) as unknown as NextRequest

const CHANGE = {
  targetId: 'thing-1',
  userId: 'user-2',
  organizationId: 'org-1',
  actor: { actorType: 'user', actorId: 'user-1' },
}

describe('createUserMembershipRoutes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
    add.mockResolvedValue({ id: 'm-1' })
    remove.mockResolvedValue(undefined)
  })

  it('POST は追加した行を、指定したキーに入れて 201 で返す', async () => {
    const res = await routes.POST(makeRequest('POST', { userId: 'user-2' }), ctx)

    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ member: { id: 'm-1' } })
    expect(add).toHaveBeenCalledWith(CHANGE)
  })

  it('DELETE は対象を外して success を返す', async () => {
    const res = await routes.DELETE(makeRequest('DELETE', { userId: 'user-2' }), ctx)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(remove).toHaveBeenCalledWith(CHANGE)
  })

  describe.each([
    ['POST', routes.POST, add],
    ['DELETE', routes.DELETE, remove],
  ] as const)('%s', (method, handler, operation) => {
    it('権限がなければ 403 を返し、何もしない', async () => {
      mocks.usersFindFirst.mockResolvedValue({ role: 'member' })

      const res = await handler(makeRequest(method, { userId: 'user-2' }), ctx)

      expect(res.status).toBe(403)
      expect(operation).not.toHaveBeenCalled()
    })

    it('userId がなければ 400 を返し、何もしない', async () => {
      const res = await handler(makeRequest(method, {}), ctx)

      expect(res.status).toBe(400)
      expect(operation).not.toHaveBeenCalled()
    })

    it('サービス層の例外を mapError で変換する', async () => {
      operation.mockRejectedValue(new RangeError('変換された'))

      const res = await handler(makeRequest(method, { userId: 'user-2' }), ctx)

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: '変換された' })
    })
  })
})
