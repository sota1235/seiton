import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  dismissLeak: vi.fn(),
  cancelLeakDismissal: vi.fn(),
  LeakError: class LeakError extends Error {},
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  assertValidActor: vi.fn(),
  authenticateApiToken: vi.fn(),
  dismissLeak: mocks.dismissLeak,
  cancelLeakDismissal: mocks.cancelLeakDismissal,
  LeakError: mocks.LeakError,
  organizations: { id: 'organizations.id' },
  users: { id: 'users.id', organizationId: 'users.organization_id', role: 'users.role', removedAt: 'users.removed_at' },
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
}))

import { DELETE, POST } from './route'

const coveredUntil = '2026-12-27T00:00:00.000Z'
const ctx = { params: Promise.resolve({ leakId: 'leak-1' }) }
const target = { organizationId: 'org-1', leakId: 'leak-1', actor: { actorType: 'user', actorId: 'user-1' } }

const request = (method: string, body?: unknown) =>
  new Request('http://localhost/api/leaks/leak-1/dismissal', {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }) as unknown as NextRequest

describe('/api/leaks/[leakId]/dismissal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
  })

  it('理由とメモを付けて対応不要にする。空のメモは保存しない', async () => {
    expect((await POST(request('POST', { reason: 'accepted', note: ' 期限まで ', coveredUntil }), ctx)).status).toBe(204)
    expect(mocks.dismissLeak).toHaveBeenLastCalledWith({ ...target, reason: 'accepted', note: '期限まで', coveredUntil: new Date(coveredUntil) })

    await POST(request('POST', { reason: 'test', note: ' ', coveredUntil }), ctx)
    expect(mocks.dismissLeak).toHaveBeenLastCalledWith({ ...target, reason: 'test', note: null, coveredUntil: new Date(coveredUntil) })
  })

  it.each([
    { coveredUntil },
    { reason: 'other', coveredUntil },
    { reason: 'test', note: 'a'.repeat(501), coveredUntil },
    { reason: 'test' },
  ])('%j は 400 で拒否する', async (body) => {
    expect((await POST(request('POST', body), ctx)).status).toBe(400)
    expect(mocks.dismissLeak).not.toHaveBeenCalled()
  })

  it('取り消す', async () => {
    expect((await DELETE(request('DELETE'), ctx)).status).toBe(204)
    expect(mocks.cancelLeakDismissal).toHaveBeenCalledWith(target)
  })

  it('存在しない、またはほかの組織のキーは 404', async () => {
    mocks.dismissLeak.mockRejectedValue(new mocks.LeakError('漏洩したキーが見つかりません'))
    expect((await POST(request('POST', { reason: 'test', coveredUntil }), ctx)).status).toBe(404)
  })
})
