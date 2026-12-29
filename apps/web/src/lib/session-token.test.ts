import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }))

vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.findFirst } } },
  users: { id: 'users.id', removedAt: 'users.removed_at' },
}))
vi.mock('drizzle-orm', () => ({ and: vi.fn(), eq: vi.fn(), isNull: vi.fn() }))

import { refreshSessionToken } from './session-token'

const token = { userId: 'user-1', organizationId: 'org-1', role: 'admin' as const }

describe('refreshSessionToken', () => {
  beforeEach(() => vi.clearAllMocks())

  it('ロールを DB の最新の値にし、ほかの項目は変えない', async () => {
    mocks.findFirst.mockResolvedValue({ role: 'member' })
    expect(await refreshSessionToken(token)).toEqual({ ...token, role: 'member' })
  })

  it('ロールの入っていない古いトークンにも、ロールを入れる', async () => {
    mocks.findFirst.mockResolvedValue({ role: 'admin' })
    expect(await refreshSessionToken({ userId: 'user-1' })).toEqual({ userId: 'user-1', role: 'admin' })
  })

  it('組織から外された人は null', async () => {
    mocks.findFirst.mockResolvedValue(undefined)
    expect(await refreshSessionToken(token)).toBeNull()
  })

  it('DB に接続できないときは、全員をログアウトさせないよう元のトークンを返す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.findFirst.mockRejectedValue(new Error('connection refused'))
    expect(await refreshSessionToken(token)).toEqual(token)
  })

  it('userId のないトークンでは DB を見ない', async () => {
    expect(await refreshSessionToken({})).toEqual({})
    expect(mocks.findFirst).not.toHaveBeenCalled()
  })
})
