import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ auth: vi.fn(), usersFindFirst: vi.fn(), updateDeadlineDm: vi.fn() }))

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
  updateDeadlineDm: mocks.updateDeadlineDm,
}))

import { PUT } from './route'

const put = (body: unknown) =>
  PUT(
    new Request('http://localhost/api/settings/deadline-dm', {
      method: 'PUT',
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({}) },
  )

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
})

describe('PUT /api/settings/deadline-dm', () => {
  it('admin は、自分の組織の設定を切り替えられる', async () => {
    expect((await put({ enabled: true })).status).toBe(200)
    expect(mocks.updateDeadlineDm).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', enabled: true }),
    )
  })

  it('member には許可しない', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    expect((await put({ enabled: true })).status).toBe(403)
    expect(mocks.updateDeadlineDm).not.toHaveBeenCalled()
  })

  it('真偽値でなければ拒否する', async () => {
    expect((await put({ enabled: 'true' })).status).toBe(400)
  })
})
