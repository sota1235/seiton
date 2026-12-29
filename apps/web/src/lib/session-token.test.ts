import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }))

vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.findFirst } } },
  users: { id: 'users.id', removedAt: 'users.removed_at' },
}))
vi.mock('drizzle-orm', () => ({ and: vi.fn(), eq: vi.fn(), isNull: vi.fn() }))

import { isSessionExpired, refreshSessionToken, SESSION_MAX_AGE_SECONDS } from './session-token'

const NOW = 1_800_000_000
const DAY = 24 * 60 * 60
/** 1 分前にログインしたセッション */
const token = { userId: 'user-1', organizationId: 'org-1', role: 'admin' as const, signedInAt: NOW - 60 }

describe('isSessionExpired', () => {
  it('有効期間は 7 日', () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(7 * DAY)
  })

  it('ログインから 7 日たつ直前までは期限内', () => {
    expect(isSessionExpired({ signedInAt: NOW - 7 * DAY + 1 }, NOW)).toBe(false)
  })

  it('ログインからちょうど 7 日で期限切れ', () => {
    expect(isSessionExpired({ signedInAt: NOW - 7 * DAY }, NOW)).toBe(true)
  })

  it('ログインの時刻を持たないセッションは期限切れ', () => {
    expect(isSessionExpired({ userId: 'user-1' }, NOW)).toBe(true)
  })

  it.each([
    ['文字列', String(NOW)],
    ['NaN', Number.NaN],
    ['無限大', Number.POSITIVE_INFINITY],
    ['null', null],
  ])('ログインの時刻が数値でなければ期限切れ（%s）', (_name, signedInAt) => {
    expect(isSessionExpired({ signedInAt: signedInAt as never }, NOW)).toBe(true)
  })
})

describe('refreshSessionToken', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.useRealTimers())

  it('ロールを DB の最新の値にし、ログインの時刻などほかの項目は変えない', async () => {
    mocks.findFirst.mockResolvedValue({ role: 'member' })
    expect(await refreshSessionToken(token, NOW)).toEqual({ ...token, role: 'member' })
  })

  it('ロールの入っていない古いトークンにも、ロールを入れる', async () => {
    mocks.findFirst.mockResolvedValue({ role: 'admin' })
    expect(await refreshSessionToken({ userId: 'user-1', signedInAt: NOW - 60 }, NOW)).toEqual({
      userId: 'user-1',
      signedInAt: NOW - 60,
      role: 'admin',
    })
  })

  it('組織から外された人は null', async () => {
    mocks.findFirst.mockResolvedValue(undefined)
    expect(await refreshSessionToken(token, NOW)).toBeNull()
  })

  it('DB に接続できないときは、全員をログアウトさせないよう元のトークンを返す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.findFirst.mockRejectedValue(new Error('connection refused'))
    expect(await refreshSessionToken(token, NOW)).toEqual(token)
  })

  it('userId のないトークンでは DB を見ない', async () => {
    expect(await refreshSessionToken({ signedInAt: NOW - 60 }, NOW)).toEqual({ signedInAt: NOW - 60 })
    expect(mocks.findFirst).not.toHaveBeenCalled()
  })

  it('userId のないトークンも、期限切れなら null', async () => {
    expect(await refreshSessionToken({ signedInAt: NOW - 8 * DAY }, NOW)).toBeNull()
    expect(await refreshSessionToken({}, NOW)).toBeNull()
  })

  it('ログインから 7 日を過ぎたセッションは、在籍していても null。DB は見ない', async () => {
    mocks.findFirst.mockResolvedValue({ role: 'admin' })
    expect(await refreshSessionToken({ ...token, signedInAt: NOW - 7 * DAY }, NOW)).toBeNull()
    expect(mocks.findFirst).not.toHaveBeenCalled()
  })

  it('ログインの時刻を持たないセッション（期限の仕組みを入れる前に発行したもの）は null', async () => {
    mocks.findFirst.mockResolvedValue({ role: 'admin' })
    expect(await refreshSessionToken({ userId: 'user-1', organizationId: 'org-1', role: 'admin' }, NOW)).toBeNull()
  })

  it('時刻を渡さなければ、いまの時刻で期限を確かめる', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW * 1000)
    mocks.findFirst.mockResolvedValue({ role: 'admin' })

    expect(await refreshSessionToken({ ...token, signedInAt: NOW - 7 * DAY + 1 })).not.toBeNull()
    expect(await refreshSessionToken({ ...token, signedInAt: NOW - 7 * DAY })).toBeNull()
  })
})
