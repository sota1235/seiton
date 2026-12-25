import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { JWT } from 'next-auth/jwt'

const mocks = vi.hoisted(() => ({
  usersFindFirst: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.usersFindFirst } } },
  users: { id: 'users.id', email: 'users.email', organizationId: 'users.organization_id' },
}))

vi.mock('drizzle-orm', () => ({
  and: (...conditions: unknown[]) => ({ op: 'and', conditions }),
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
}))

import type { Session } from 'next-auth'
import {
  SESSION_CHECK_TIMEOUT_MS,
  SESSION_MAX_AGE_SECONDS,
  isSessionExpired,
  issueSessionToken,
  refreshSessionToken,
  sessionCallback,
  sessionTokenCallback,
  type SessionUser,
} from './session-token'

const NOW = 1_800_000_000

const activeUser: SessionUser = {
  id: 'user-1',
  organizationId: 'org-1',
  role: 'member',
  deactivatedAt: null,
  sessionVersion: 2,
}

/** 指定したクレームを持たないトークン */
function without(token: JWT, claim: keyof JWT): JWT {
  const copy: JWT = { ...token }
  delete copy[claim]
  return copy
}

/** activeUser が NOW にサインインして発行されたセッション */
const validToken: JWT = {
  sub: 'google-sub',
  name: 'User',
  email: 'user@example.com',
  userId: 'user-1',
  organizationId: 'org-1',
  role: 'member',
  sessionVersion: 2,
  signedInAt: NOW,
}

describe('セッションの有効期間', () => {
  it('Auth.js の既定（30 日）より短い', () => {
    expect(SESSION_MAX_AGE_SECONDS).toBeLessThan(30 * 24 * 60 * 60)
    expect(SESSION_MAX_AGE_SECONDS).toBeGreaterThan(0)
  })
})

describe('issueSessionToken', () => {
  it('ユーザーの ID・組織・ロール・セッションの世代と、サインインの時刻を持たせる', () => {
    const token = issueSessionToken({ sub: 'google-sub', email: 'user@example.com' }, activeUser, NOW)

    expect(token).toEqual({
      sub: 'google-sub',
      email: 'user@example.com',
      userId: 'user-1',
      organizationId: 'org-1',
      role: 'member',
      sessionVersion: 2,
      signedInAt: NOW,
    })
  })

  it('DB にユーザーがいなければ発行しない', () => {
    expect(issueSessionToken({ sub: 'google-sub' }, undefined, NOW)).toBeNull()
  })

  it('無効化されたユーザーには発行しない', () => {
    const deactivated = { ...activeUser, deactivatedAt: new Date('2026-01-01T00:00:00Z') }

    expect(issueSessionToken({ sub: 'google-sub' }, deactivated, NOW)).toBeNull()
  })

  it('引き継いだトークンのクレームより、DB の値を優先する', () => {
    const stale: JWT = { userId: 'someone-else', organizationId: 'other-org', role: 'admin', signedInAt: 1 }

    expect(issueSessionToken(stale, activeUser, NOW)).toMatchObject({
      userId: 'user-1',
      organizationId: 'org-1',
      role: 'member',
      signedInAt: NOW,
    })
  })
})

describe('isSessionExpired', () => {
  it('サインインから有効期間が過ぎるまでは有効', () => {
    expect(isSessionExpired(validToken, NOW)).toBe(false)
    expect(isSessionExpired(validToken, NOW + SESSION_MAX_AGE_SECONDS - 1)).toBe(false)
  })

  it('サインインから有効期間が過ぎたら期限切れ', () => {
    expect(isSessionExpired(validToken, NOW + SESSION_MAX_AGE_SECONDS)).toBe(true)
    expect(isSessionExpired(validToken, NOW + SESSION_MAX_AGE_SECONDS * 10)).toBe(true)
  })

  it.each([
    ['無い', undefined],
    ['文字列', String(NOW)],
    ['NaN', Number.NaN],
    ['無限大', Number.POSITIVE_INFINITY],
    ['null', null],
  ])('サインインの時刻が%sセッションは期限切れとして扱う', (_label, signedInAt) => {
    const token = { ...validToken, signedInAt } as unknown as JWT

    expect(isSessionExpired(token, NOW)).toBe(true)
  })

  it('サーバー間の時計のずれでサインインの時刻が少し先でも、期限切れにしない', () => {
    expect(isSessionExpired({ ...validToken, signedInAt: NOW + 30 }, NOW)).toBe(false)
  })
})

describe('refreshSessionToken', () => {
  it('有効なセッションはそのまま通す', () => {
    expect(refreshSessionToken(validToken, activeUser, NOW + 60)).toEqual(validToken)
  })

  it('サインインの時刻は更新しない（使い続けても期限は延びない）', () => {
    const refreshed = refreshSessionToken(validToken, activeUser, NOW + SESSION_MAX_AGE_SECONDS - 1)

    expect(refreshed?.signedInAt).toBe(NOW)
    // 更新後のトークンを使い続けても、サインインから有効期間が過ぎれば失効する
    expect(refreshSessionToken(refreshed!, activeUser, NOW + SESSION_MAX_AGE_SECONDS)).toBeNull()
  })

  it('ロールは DB の最新の値にする（降格・昇格を次のアクセスから反映する）', () => {
    const promoted = { ...activeUser, role: 'admin' as const }

    expect(refreshSessionToken(validToken, promoted, NOW)).toMatchObject({ role: 'admin' })
    expect(refreshSessionToken({ ...validToken, role: 'admin' }, activeUser, NOW)).toMatchObject({
      role: 'member',
    })
  })

  it('サインインから有効期間が過ぎたセッションは無効', () => {
    expect(refreshSessionToken(validToken, activeUser, NOW + SESSION_MAX_AGE_SECONDS)).toBeNull()
  })

  it('サインインの時刻を持たないセッション（導入前に発行したもの）は無効', () => {
    const legacy = without(validToken, 'signedInAt')

    expect(refreshSessionToken(legacy, activeUser, NOW)).toBeNull()
  })

  it('ユーザーが DB にいなければ無効', () => {
    expect(refreshSessionToken(validToken, undefined, NOW)).toBeNull()
  })

  it('別のユーザーの行と照らし合わせた場合は無効', () => {
    expect(refreshSessionToken(validToken, { ...activeUser, id: 'user-2' }, NOW)).toBeNull()
  })

  it('ユーザーが別の組織に属している場合は無効', () => {
    expect(refreshSessionToken(validToken, { ...activeUser, organizationId: 'org-2' }, NOW)).toBeNull()
  })

  it('無効化されたユーザーのセッションは無効', () => {
    const deactivated = { ...activeUser, deactivatedAt: new Date('2026-01-01T00:00:00Z'), sessionVersion: 3 }

    expect(refreshSessionToken(validToken, deactivated, NOW)).toBeNull()
    // 世代が一致していても、無効化されていれば通さない
    expect(refreshSessionToken({ ...validToken, sessionVersion: 3 }, deactivated, NOW)).toBeNull()
  })

  it('無効化より前に発行されたセッションは、有効化した後も無効のまま', () => {
    // 無効化で世代が 2 → 3 に進み、その後に有効化された
    const reactivated = { ...activeUser, deactivatedAt: null, sessionVersion: 3 }

    expect(refreshSessionToken(validToken, reactivated, NOW)).toBeNull()
    // 有効化の後にサインインし直したセッションは通る
    expect(refreshSessionToken({ ...validToken, sessionVersion: 3 }, reactivated, NOW)).not.toBeNull()
  })

  it('セッションの世代を持たないセッションは無効', () => {
    const withoutVersion = without(validToken, 'sessionVersion')

    expect(refreshSessionToken(withoutVersion, { ...activeUser, sessionVersion: 0 }, NOW)).toBeNull()
  })
})

describe('sessionTokenCallback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(NOW * 1000)
    mocks.usersFindFirst.mockResolvedValue(activeUser)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('サインインの直後', () => {
    it('メールアドレスでユーザーを引き、セッションを発行する', async () => {
      const token = await sessionTokenCallback({
        token: { sub: 'google-sub', email: 'user@example.com' },
        user: { email: 'user@example.com' },
      })

      expect(mocks.usersFindFirst).toHaveBeenCalledTimes(1)
      expect(mocks.usersFindFirst.mock.calls[0]?.[0]).toMatchObject({
        where: { op: 'eq', column: 'users.email', value: 'user@example.com' },
      })
      expect(token).toMatchObject({
        userId: 'user-1',
        organizationId: 'org-1',
        role: 'member',
        sessionVersion: 2,
        signedInAt: NOW,
      })
    })

    it('検証に必要な列だけを読む', async () => {
      await sessionTokenCallback({ token: {}, user: { email: 'user@example.com' } })

      expect(mocks.usersFindFirst.mock.calls[0]?.[0].columns).toEqual({
        id: true,
        organizationId: true,
        role: true,
        deactivatedAt: true,
        sessionVersion: true,
      })
    })

    it('DB にユーザーがいなければセッションを発行しない', async () => {
      mocks.usersFindFirst.mockResolvedValue(undefined)

      expect(await sessionTokenCallback({ token: {}, user: { email: 'nobody@example.com' } })).toBeNull()
    })

    it('無効化されたユーザーにはセッションを発行しない', async () => {
      mocks.usersFindFirst.mockResolvedValue({ ...activeUser, deactivatedAt: new Date() })

      expect(await sessionTokenCallback({ token: {}, user: { email: 'user@example.com' } })).toBeNull()
    })

    it.each([[null], [undefined], ['']])('メールアドレスが %s の場合はセッションを発行しない', async (email) => {
      expect(await sessionTokenCallback({ token: {}, user: { email } })).toBeNull()
      expect(mocks.usersFindFirst).not.toHaveBeenCalled()
    })

    it('引き継いだトークンが古いセッションのものでも、新しいセッションとして発行する', async () => {
      const token = await sessionTokenCallback({
        token: { ...validToken, signedInAt: 1, sessionVersion: 0 },
        user: { email: 'user@example.com' },
      })

      expect(token).toMatchObject({ signedInAt: NOW, sessionVersion: 2 })
    })
  })

  describe('セッションを読むとき', () => {
    it('セッションの組織に属するユーザーを ID で引き、有効ならトークンを返す', async () => {
      const token = await sessionTokenCallback({ token: validToken })

      expect(mocks.usersFindFirst).toHaveBeenCalledTimes(1)
      expect(mocks.usersFindFirst.mock.calls[0]?.[0].where).toEqual({
        op: 'and',
        conditions: [
          { op: 'eq', column: 'users.id', value: 'user-1' },
          { op: 'eq', column: 'users.organization_id', value: 'org-1' },
        ],
      })
      expect(token).toEqual(validToken)
    })

    it('確認が終わったら、打ち切り用のタイマーを残さない', async () => {
      await sessionTokenCallback({ token: validToken })

      expect(vi.getTimerCount()).toBe(0)
    })

    it('user が null でも、セッションの読み取りとして扱う', async () => {
      expect(await sessionTokenCallback({ token: validToken, user: null })).toEqual(validToken)
    })

    it('ロールを DB の最新の値にして返す', async () => {
      mocks.usersFindFirst.mockResolvedValue({ ...activeUser, role: 'admin' })

      expect(await sessionTokenCallback({ token: validToken })).toMatchObject({ role: 'admin' })
    })

    it('無効化されたユーザーのセッションは破棄する', async () => {
      mocks.usersFindFirst.mockResolvedValue({ ...activeUser, deactivatedAt: new Date(), sessionVersion: 3 })

      expect(await sessionTokenCallback({ token: validToken })).toBeNull()
    })

    it('無効化より前のセッションは、有効化した後も破棄する', async () => {
      mocks.usersFindFirst.mockResolvedValue({ ...activeUser, sessionVersion: 3 })

      expect(await sessionTokenCallback({ token: validToken })).toBeNull()
    })

    it('ユーザーが DB にいなければ破棄する', async () => {
      mocks.usersFindFirst.mockResolvedValue(undefined)

      expect(await sessionTokenCallback({ token: validToken })).toBeNull()
    })

    it('期限切れのセッションは、DB を見ずに破棄する', async () => {
      vi.setSystemTime((NOW + SESSION_MAX_AGE_SECONDS) * 1000)

      expect(await sessionTokenCallback({ token: validToken })).toBeNull()
      expect(mocks.usersFindFirst).not.toHaveBeenCalled()
    })

    it('導入前に発行されたセッション（サインインの時刻が無い）は、DB を見ずに破棄する', async () => {
      const legacy: JWT = { userId: 'user-1', organizationId: 'org-1', role: 'admin' }

      expect(await sessionTokenCallback({ token: legacy })).toBeNull()
      expect(mocks.usersFindFirst).not.toHaveBeenCalled()
    })

    it.each([['userId'], ['organizationId']] as const)(
      '%s を持たないセッションは、DB を見ずに破棄する',
      async (claim) => {
        expect(await sessionTokenCallback({ token: without(validToken, claim) })).toBeNull()
        expect(mocks.usersFindFirst).not.toHaveBeenCalled()
      },
    )
  })

  describe('DB に問い合わせできなかったとき', () => {
    let consoleError: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
      consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      mocks.usersFindFirst.mockRejectedValue(new Error('connection refused'))
    })

    afterEach(() => {
      consoleError.mockRestore()
    })

    it('セッションを破棄せず（null にも例外にもしない）、確認できなかった印を付けて返す', async () => {
      // null・例外は Auth.js が Cookie を削除する。DB が一瞬つながらなかっただけで、
      // その間にアクセスした全員がサインアウトされてしまう
      const result = await sessionTokenCallback({ token: validToken })

      expect(result).toEqual({ ...validToken, sessionCheckFailed: true })
    })

    it('原因をログに残す', async () => {
      await sessionTokenCallback({ token: validToken })

      expect(consoleError).toHaveBeenCalledTimes(1)
      expect(consoleError.mock.calls[0]?.[1]).toEqual(new Error('connection refused'))
    })

    it('印の付いたセッションは、sessionCallback を通すとユーザーを特定できない（有効として通さない）', async () => {
      const token = await sessionTokenCallback({ token: { ...validToken, role: 'admin' } })

      const session = sessionCallback({ session: baseSession(), token: token! })

      expect(session.user.id).toBe('')
      expect(session.user.organizationId).toBe('')
      expect(session.user.role).toBe('member')
      expect(session.error).toBe('SessionCheckUnavailable')
    })

    it('次に読めたときは印を外し、あらためて DB と照らし合わせて通す', async () => {
      const failed = await sessionTokenCallback({ token: validToken })
      mocks.usersFindFirst.mockResolvedValue({ ...activeUser, role: 'admin' })

      const recovered = await sessionTokenCallback({ token: failed! })

      expect(recovered).toEqual({ ...validToken, role: 'admin' })
      expect(recovered).not.toHaveProperty('sessionCheckFailed')
    })

    it('次に読めたときに無効化されていれば、破棄する', async () => {
      const failed = await sessionTokenCallback({ token: validToken })
      mocks.usersFindFirst.mockResolvedValue({ ...activeUser, deactivatedAt: new Date(), sessionVersion: 3 })

      expect(await sessionTokenCallback({ token: failed! })).toBeNull()
    })

    it('続けて失敗しても、印が付いたままになるだけ', async () => {
      const first = await sessionTokenCallback({ token: validToken })
      const second = await sessionTokenCallback({ token: first! })

      expect(second).toEqual({ ...validToken, sessionCheckFailed: true })
    })

    it('期限切れのセッションは、DB に問い合わせできなくても破棄する', async () => {
      vi.setSystemTime((NOW + SESSION_MAX_AGE_SECONDS) * 1000)

      expect(await sessionTokenCallback({ token: { ...validToken, sessionCheckFailed: true } })).toBeNull()
      expect(mocks.usersFindFirst).not.toHaveBeenCalled()
    })

    it('サインインの途中だった場合は、例外のままサインインを失敗させる', async () => {
      await expect(
        sessionTokenCallback({ token: { sub: 'google-sub' }, user: { email: 'user@example.com' } }),
      ).rejects.toThrow('connection refused')
    })
  })

  describe('DB から応答が返ってこないとき', () => {
    let consoleError: ReturnType<typeof vi.spyOn>
    /** 応答を保留したままの問い合わせ。テストから後で決着させる */
    let pending: { resolve: (user: SessionUser | undefined) => void; reject: (err: Error) => void }

    beforeEach(() => {
      consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      mocks.usersFindFirst.mockImplementation(
        () =>
          new Promise<SessionUser | undefined>((resolve, reject) => {
            pending = { resolve, reject }
          }),
      )
    })

    afterEach(() => {
      consoleError.mockRestore()
    })

    it('上限の時間までは待ち、その間に返ってきた結果を使う', async () => {
      const result = sessionTokenCallback({ token: validToken })

      await vi.advanceTimersByTimeAsync(SESSION_CHECK_TIMEOUT_MS - 1)
      pending.resolve({ ...activeUser, role: 'admin' })

      expect(await result).toEqual({ ...validToken, role: 'admin' })
      expect(consoleError).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('上限の時間を過ぎたら待つのをやめ、確認できなかった印を付けて返す（破棄はしない）', async () => {
      // 待ち続けると、proxy を通るすべてのリクエストが応答しなくなる
      let settled = false
      const result = sessionTokenCallback({ token: validToken }).then((token) => {
        settled = true
        return token
      })

      await vi.advanceTimersByTimeAsync(SESSION_CHECK_TIMEOUT_MS - 1)
      expect(settled).toBe(false)

      await vi.advanceTimersByTimeAsync(1)
      expect(await result).toEqual({ ...validToken, sessionCheckFailed: true })
      expect(String(consoleError.mock.calls[0]?.[1])).toContain(`${SESSION_CHECK_TIMEOUT_MS} ms`)
    })

    it('打ち切った後で問い合わせが失敗しても、処理されない例外を残さない', async () => {
      const unhandled = vi.fn()
      process.on('unhandledRejection', unhandled)
      try {
        const result = sessionTokenCallback({ token: validToken })
        await vi.advanceTimersByTimeAsync(SESSION_CHECK_TIMEOUT_MS)
        await result

        pending.reject(new Error('connection terminated'))
        // unhandledRejection は、マイクロタスクが空になった後で通知される
        vi.useRealTimers()
        await new Promise((resolve) => setTimeout(resolve, 10))

        expect(unhandled).not.toHaveBeenCalled()
      } finally {
        process.off('unhandledRejection', unhandled)
      }
    })

    it('サインインの有効期間は、待っている間も延びない', async () => {
      const result = sessionTokenCallback({ token: validToken })
      await vi.advanceTimersByTimeAsync(SESSION_CHECK_TIMEOUT_MS)

      expect((await result)?.signedInAt).toBe(NOW)
    })
  })
})

/** Auth.js が session コールバックへ渡す、アプリの項目を載せる前のセッション */
function baseSession(): Session {
  return {
    user: { name: 'User', email: 'user@example.com', image: null },
    expires: '2027-01-01T00:00:00.000Z',
  } as Session
}

describe('sessionCallback', () => {
  it('トークンの ID・組織・ロールをセッションに載せる', () => {
    const session = sessionCallback({ session: baseSession(), token: { ...validToken, role: 'admin' } })

    expect(session.user).toEqual({
      name: 'User',
      email: 'user@example.com',
      image: null,
      id: 'user-1',
      organizationId: 'org-1',
      role: 'admin',
    })
    expect(session.error).toBeUndefined()
  })

  it('セッションの世代やサインインの時刻など、検証用のクレームは載せない', () => {
    const session = sessionCallback({ session: baseSession(), token: validToken })

    expect(session).not.toHaveProperty('sessionVersion')
    expect(session).not.toHaveProperty('signedInAt')
    expect(session.user).not.toHaveProperty('sessionVersion')
    expect(session.user).not.toHaveProperty('signedInAt')
  })

  it('クレームの欠けたトークンでは、空の ID と最小のロールにする', () => {
    const session = sessionCallback({ session: baseSession(), token: { sub: 'google-sub' } })

    expect(session.user.id).toBe('')
    expect(session.user.organizationId).toBe('')
    expect(session.user.role).toBe('member')
  })

  it('DB と照らし合わせられなかったセッションには、トークンの ID・組織・ロールを載せない', () => {
    const session = sessionCallback({
      session: baseSession(),
      token: { ...validToken, role: 'admin', sessionCheckFailed: true },
    })

    expect(session.user.id).toBe('')
    expect(session.user.organizationId).toBe('')
    expect(session.user.role).toBe('member')
    expect(session.error).toBe('SessionCheckUnavailable')
  })
})
