import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextAuthConfig } from 'next-auth'
import type { JWT } from 'next-auth/jwt'

/**
 * Auth.js に渡している設定のうち、セッションの期限に関わる部分を確かめる。
 *
 * E2E はセッションの Cookie を自分で発行するため、ログインのときの処理（jwt コールバックの
 * 最初の呼び出し）を通らない。ログインの時刻を入れ忘れると、ログインした直後に期限切れになり、
 * 誰もログインできなくなる。ここでは Auth.js だけを差し替え、コールバックそのものを呼ぶ
 */

const mocks = vi.hoisted(() => ({
  config: undefined as NextAuthConfig | undefined,
  findFirst: vi.fn(),
}))

vi.mock('next-auth', () => ({
  default: (config: NextAuthConfig) => {
    mocks.config = config
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() }
  },
}))
vi.mock('next-auth/providers/google', () => ({ default: () => ({ id: 'google' }) }))
vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.findFirst } } },
  users: { id: 'users.id', email: 'users.email', removedAt: 'users.removed_at' },
}))
vi.mock('drizzle-orm', () => ({ and: vi.fn(), eq: vi.fn(), isNull: vi.fn() }))
vi.mock('./sign-in-callback', () => ({ handleSignIn: vi.fn() }))

import './auth'
import { SESSION_MAX_AGE_SECONDS } from './session-token'

const NOW = 1_800_000_000
const DAY = 24 * 60 * 60
const dbUser = { id: 'user-1', organizationId: 'org-1', role: 'member' as const }

type JwtCallback = (params: { token: JWT; user?: { email?: string | null } }) => Promise<JWT | null>
const jwt = (params: Parameters<JwtCallback>[0]) => (mocks.config!.callbacks!.jwt as unknown as JwtCallback)(params)

/** ログインしてセッションを発行する */
const signIn = () => jwt({ token: { sub: 'google-sub' }, user: { email: 'user@example.com' } })
const advanceSeconds = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000)

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(NOW * 1000)
  mocks.findFirst.mockResolvedValue(dbUser)
})

afterEach(() => vi.useRealTimers())

describe('jwt コールバック', () => {
  it('ログインのとき、DB のユーザーとログインの時刻をセッションに入れる', async () => {
    expect(await signIn()).toEqual({
      sub: 'google-sub',
      userId: 'user-1',
      organizationId: 'org-1',
      role: 'member',
      signedInAt: NOW,
    })
  })

  it('ログインした直後のセッションは、次に読むときも使える', async () => {
    const issued = await signIn()

    expect(await jwt({ token: issued! })).toEqual(issued)
  })

  it('使い続けても期限は延びず、ログインから 7 日で null（ログアウト）になる', async () => {
    let token = await signIn()

    // 毎日使う。読むたびに発行し直されるトークンを、次の日に渡す
    for (let day = 1; day <= 6; day++) {
      advanceSeconds(DAY)
      token = await jwt({ token: token! })
      expect(token, `${day} 日後`).toMatchObject({ userId: 'user-1', signedInAt: NOW })
    }

    advanceSeconds(DAY - 1)
    expect(await jwt({ token: token! })).not.toBeNull()
    advanceSeconds(1)
    expect(await jwt({ token: token! })).toBeNull()
  })
})

describe('セッションの設定', () => {
  it('Cookie の期限も 7 日にする', () => {
    expect(mocks.config!.session).toEqual({ maxAge: SESSION_MAX_AGE_SECONDS })
    expect(SESSION_MAX_AGE_SECONDS).toBe(7 * DAY)
  })
})
