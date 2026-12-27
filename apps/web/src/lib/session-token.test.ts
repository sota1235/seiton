import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }))

vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.findFirst } } },
  users: { id: 'users.id', removedAt: 'users.removed_at' },
}))
vi.mock('drizzle-orm', () => ({ and: vi.fn(), eq: vi.fn(), isNull: vi.fn() }))

import { isSessionUserActive } from './session-token'

describe('isSessionUserActive', () => {
  beforeEach(() => vi.clearAllMocks())

  it('在籍中の人は true、外された人は false', async () => {
    mocks.findFirst.mockResolvedValueOnce({ id: 'user-1' }).mockResolvedValueOnce(undefined)
    expect(await isSessionUserActive('user-1')).toBe(true)
    expect(await isSessionUserActive('user-1')).toBe(false)
  })

  it('DB に接続できないときは、全員をログアウトさせないよう true を返す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.findFirst.mockRejectedValue(new Error('connection refused'))
    expect(await isSessionUserActive('user-1')).toBe(true)
  })
})
