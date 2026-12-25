import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * 実際の Auth.js（next-auth）を通して、セッションの読み取りと proxy の動作を確かめる。
 *
 * セッションの有効・無効は session-token.ts が決めるが、その結果どうなるか
 *（Cookie を消すのか残すのか）を決めているのは Auth.js の内部の実装:
 * - jwt コールバックが null を返す・例外を投げる → セッションの Cookie を削除する
 * - トークンを返す → Cookie を発行し直す
 * session-token.test.ts と proxy.test.ts は Auth.js を差し替えているため、Auth.js の更新で
 * この前提が変わっても気づけない。ここでは差し替えるのを DB だけにして、前提ごと確かめる
 */

const SECRET = 'unit-test-secret-unit-test-secret-0123456789'

const mocks = vi.hoisted(() => {
  // auth.ts は読み込み時に環境変数を読むため、import より前に設定する
  process.env['AUTH_SECRET'] = 'unit-test-secret-unit-test-secret-0123456789'
  process.env['GOOGLE_CLIENT_ID'] = 'unit-test-client-id'
  process.env['GOOGLE_CLIENT_SECRET'] = 'unit-test-client-secret'
  delete process.env['AUTH_URL']
  delete process.env['NEXTAUTH_URL']
  return { usersFindFirst: vi.fn() }
})

vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.usersFindFirst } } },
  users: { id: 'users.id', email: 'users.email', organizationId: 'users.organization_id' },
}))
// サインインの処理（Google とのやり取り・ユーザーの登録）は、このテストでは通らない
vi.mock('./sign-in-callback', () => ({ handleSignIn: vi.fn() }))

import { NextRequest } from 'next/server'
import { decode, encode, type JWT } from 'next-auth/jwt'
import { handlers } from './auth'
import { SESSION_MAX_AGE_SECONDS, type SessionUser } from './session-token'
import proxy from '../proxy'

/** http でアクセスしたときの、Auth.js のセッション Cookie の名前 */
const SESSION_COOKIE = 'authjs.session-token'
const ORIGIN = 'http://localhost:3000'
const UNAVAILABLE_MESSAGE = 'サインインの状態を確認できませんでした。しばらくしてからもう一度お試しください。'

const nowSeconds = () => Math.floor(Date.now() / 1000)

const dbUser: SessionUser = {
  id: 'user-1',
  organizationId: 'org-1',
  role: 'member',
  deactivatedAt: null,
  sessionVersion: 2,
}

/** dbUser が 100 秒前にサインインして発行されたセッション */
function validClaims(): JWT {
  return {
    sub: 'google-sub',
    name: 'User',
    email: 'user@example.com',
    userId: 'user-1',
    organizationId: 'org-1',
    role: 'member',
    sessionVersion: 2,
    signedInAt: nowSeconds() - 100,
  }
}

async function cookieFor(claims: JWT): Promise<string> {
  return `${SESSION_COOKIE}=${await encode({ token: claims, secret: SECRET, salt: SESSION_COOKIE })}`
}

function requestTo(pathname: string, cookie?: string): NextRequest {
  const headers: Record<string, string> = { host: 'localhost:3000', 'x-forwarded-proto': 'http' }
  if (cookie) headers['cookie'] = cookie
  return new NextRequest(`${ORIGIN}${pathname}`, { headers })
}

type CookieOutcome =
  /** Set-Cookie にセッションの Cookie が無い（ブラウザの Cookie はそのまま） */
  | { kind: 'untouched' }
  /** セッションの Cookie を削除した（サインアウトされる） */
  | { kind: 'cleared' }
  /** セッションの Cookie を発行し直した（サインインしたまま） */
  | { kind: 'reissued'; cookie: string; claims: JWT; expires: Date | null }

/** 応答が、ブラウザのセッション Cookie をどうするか */
async function sessionCookieOutcome(res: Response): Promise<CookieOutcome> {
  const setCookies = res.headers.getSetCookie().filter((c) => c.startsWith(`${SESSION_COOKIE}=`))
  const last = setCookies.at(-1)
  if (last === undefined) return { kind: 'untouched' }

  const [pair = '', ...attributes] = last.split('; ')
  const value = pair.slice(SESSION_COOKIE.length + 1)
  if (value === '') return { kind: 'cleared' }

  const claims = await decode({ token: value, secret: SECRET, salt: SESSION_COOKIE })
  if (!claims) throw new Error('The reissued session cookie could not be decoded')
  const expiresAttribute = attributes.find((a) => a.toLowerCase().startsWith('expires='))
  return {
    kind: 'reissued',
    cookie: pair,
    claims,
    expires: expiresAttribute ? new Date(expiresAttribute.slice('expires='.length)) : null,
  }
}

/** Auth.js が付け足す管理用のクレーム（期限・発行時刻・ID）を除いた、アプリのクレーム */
function appClaims(claims: JWT): JWT {
  const copy: JWT = { ...claims }
  delete copy.exp
  delete copy.iat
  delete copy.jti
  return copy
}

async function readSession(cookie?: string): Promise<{ res: Response; body: Record<string, unknown> | null }> {
  const res = await handlers.GET(requestTo('/api/auth/session', cookie))
  return { res, body: (await res.json()) as Record<string, unknown> | null }
}

async function runProxy(pathname: string, cookie?: string): Promise<Response> {
  const handler = proxy as unknown as (req: NextRequest, event: unknown) => Promise<Response>
  return handler(requestTo(pathname, cookie), {})
}

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.clearAllMocks()
  mocks.usersFindFirst.mockResolvedValue(dbUser)
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  consoleError.mockRestore()
})

describe('セッションの読み取り（GET /api/auth/session）', () => {
  it('有効なセッションは、DB のユーザーの ID・組織・ロールを載せて返す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ ...dbUser, role: 'admin' })

    const { res, body } = await readSession(await cookieFor(validClaims()))

    expect(res.status).toBe(200)
    expect(body).toMatchObject({
      user: { id: 'user-1', organizationId: 'org-1', role: 'admin', email: 'user@example.com' },
    })
    expect(body).not.toHaveProperty('error')
  })

  it('検証用のクレーム（セッションの世代・サインインの時刻など）は、応答に含めない', async () => {
    const { body } = await readSession(await cookieFor(validClaims()))

    const text = JSON.stringify(body)
    expect(text).toContain('user-1')
    expect(text).not.toContain('sessionVersion')
    expect(text).not.toContain('signedInAt')
    expect(text).not.toContain('sessionCheckFailed')
  })

  it('読むたびに Cookie を発行し直すが、サインインの時刻は変えない（使い続けても期限は延びない）', async () => {
    const claims = validClaims()

    const { res } = await readSession(await cookieFor(claims))

    const outcome = await sessionCookieOutcome(res)
    expect(outcome.kind).toBe('reissued')
    if (outcome.kind !== 'reissued') return
    expect(appClaims(outcome.claims)).toEqual(claims)
  })

  it('Cookie の期限は、Auth.js の既定（30 日）ではなく有効期間（7 日）にする', async () => {
    const { res } = await readSession(await cookieFor(validClaims()))

    const outcome = await sessionCookieOutcome(res)
    if (outcome.kind !== 'reissued' || !outcome.expires) throw new Error('expected a reissued cookie')
    const lifetimeSeconds = outcome.expires.getTime() / 1000 - nowSeconds()
    expect(Math.abs(lifetimeSeconds - SESSION_MAX_AGE_SECONDS)).toBeLessThan(60)
    expect(SESSION_MAX_AGE_SECONDS).toBe(7 * 24 * 60 * 60)
  })

  it('Cookie が無ければ、セッションなし（null）を返す', async () => {
    const { body } = await readSession()

    expect(body).toBeNull()
    expect(mocks.usersFindFirst).not.toHaveBeenCalled()
  })

  it.each([
    ['無効化されたユーザー', { ...dbUser, deactivatedAt: new Date(), sessionVersion: 3 }],
    ['無効化より前に発行された（有効化はされている）', { ...dbUser, sessionVersion: 3 }],
    ['別の組織に移っているユーザー', { ...dbUser, organizationId: 'org-2' }],
    ['DB にいないユーザー', undefined],
  ])('%sのセッションは、無いものとして扱い Cookie を削除する', async (_label, row) => {
    mocks.usersFindFirst.mockResolvedValue(row)

    const { res, body } = await readSession(await cookieFor(validClaims()))

    expect(body).toBeNull()
    expect(await sessionCookieOutcome(res)).toEqual({ kind: 'cleared' })
  })

  it.each([
    ['サインインから有効期間が過ぎた', { signedInAt: nowSeconds() - SESSION_MAX_AGE_SECONDS }],
    ['サインインの時刻を持たない（この仕組みの導入前に発行した）', { signedInAt: undefined }],
  ])('%sセッションは、DB を見ずに Cookie を削除する', async (_label, override) => {
    const claims: JWT = { ...validClaims(), ...override }
    if (override.signedInAt === undefined) delete claims.signedInAt

    const { res, body } = await readSession(await cookieFor(claims))

    expect(body).toBeNull()
    expect(await sessionCookieOutcome(res)).toEqual({ kind: 'cleared' })
    expect(mocks.usersFindFirst).not.toHaveBeenCalled()
  })

  describe('DB に問い合わせできなかったとき', () => {
    beforeEach(() => {
      mocks.usersFindFirst.mockRejectedValue(new Error('connection refused'))
    })

    it('ユーザーを特定できないセッションを返す（サインイン済みとしては扱わせない）', async () => {
      const { res, body } = await readSession(await cookieFor({ ...validClaims(), role: 'admin' }))

      expect(res.status).toBe(200)
      expect(body).toMatchObject({
        user: { id: '', organizationId: '', role: 'member' },
        error: 'SessionCheckUnavailable',
      })
    })

    it('Cookie は削除しない（DB が一時的につながらないだけで、全員をサインアウトさせない）', async () => {
      const claims = validClaims()

      const { res } = await readSession(await cookieFor(claims))

      const outcome = await sessionCookieOutcome(res)
      expect(outcome.kind).toBe('reissued')
      if (outcome.kind !== 'reissued') return
      // 元のクレームはそのまま（サインインの時刻も延びない）で、確認できなかった印だけが付く
      expect(appClaims(outcome.claims)).toEqual({ ...claims, sessionCheckFailed: true })
    })

    it('発行し直された Cookie は、DB が戻れば元どおりのセッションとして通る', async () => {
      const claims = validClaims()
      const failed = await sessionCookieOutcome((await readSession(await cookieFor(claims))).res)
      if (failed.kind !== 'reissued') throw new Error('expected a reissued cookie')
      mocks.usersFindFirst.mockResolvedValue(dbUser)

      const { res, body } = await readSession(failed.cookie)

      expect(body).toMatchObject({ user: { id: 'user-1', organizationId: 'org-1', role: 'member' } })
      expect(body).not.toHaveProperty('error')
      const recovered = await sessionCookieOutcome(res)
      if (recovered.kind !== 'reissued') throw new Error('expected a reissued cookie')
      expect(appClaims(recovered.claims)).toEqual(claims)
    })

    it('DB が戻ったときに無効化されていれば、その時点で Cookie を削除する', async () => {
      const failed = await sessionCookieOutcome((await readSession(await cookieFor(validClaims()))).res)
      if (failed.kind !== 'reissued') throw new Error('expected a reissued cookie')
      mocks.usersFindFirst.mockResolvedValue({ ...dbUser, deactivatedAt: new Date(), sessionVersion: 3 })

      const { res, body } = await readSession(failed.cookie)

      expect(body).toBeNull()
      expect(await sessionCookieOutcome(res)).toEqual({ kind: 'cleared' })
    })
  })
})

describe('proxy（Auth.js のラッパーを通した動作）', () => {
  /** Next.js の「そのまま先へ進める」応答（NextResponse.next()）か */
  function passedThrough(res: Response): boolean {
    return res.headers.get('x-middleware-next') === '1'
  }

  it('有効なセッションは、そのまま通す', async () => {
    const res = await runProxy('/inbox', await cookieFor(validClaims()))

    expect(passedThrough(res)).toBe(true)
    expect((await sessionCookieOutcome(res)).kind).toBe('reissued')
  })

  it('Cookie が無ければ、ログイン画面へ転送する', async () => {
    const res = await runProxy('/inbox')

    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login`)
  })

  it.each(['/inbox', '/api/tasks'])(
    '無効化されたユーザーの %s へのアクセスは、ログイン画面へ転送し、Cookie を削除する',
    async (pathname) => {
      mocks.usersFindFirst.mockResolvedValue({ ...dbUser, deactivatedAt: new Date(), sessionVersion: 3 })

      const res = await runProxy(pathname, await cookieFor(validClaims()))

      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toBe(`${ORIGIN}/login`)
      expect(await sessionCookieOutcome(res)).toEqual({ kind: 'cleared' })
    },
  )

  it('サインインから有効期間が過ぎたセッションは、ログイン画面へ転送し、Cookie を削除する', async () => {
    const expired = { ...validClaims(), signedInAt: nowSeconds() - SESSION_MAX_AGE_SECONDS }

    const res = await runProxy('/inbox', await cookieFor(expired))

    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login`)
    expect(await sessionCookieOutcome(res)).toEqual({ kind: 'cleared' })
  })

  describe('DB に問い合わせできなかったとき', () => {
    beforeEach(() => {
      mocks.usersFindFirst.mockRejectedValue(new Error('connection refused'))
    })

    it('画面へのアクセスには 503 を返し、ログイン画面へは転送せず、Cookie も削除しない', async () => {
      const claims = validClaims()

      const res = await runProxy('/inbox', await cookieFor(claims))

      expect(res.status).toBe(503)
      expect(res.headers.get('location')).toBeNull()
      expect(res.headers.get('retry-after')).toBe('5')
      expect(res.headers.get('cache-control')).toBe('no-store')
      expect(await res.text()).toBe(UNAVAILABLE_MESSAGE)
      const outcome = await sessionCookieOutcome(res)
      expect(outcome.kind).toBe('reissued')
      if (outcome.kind !== 'reissued') return
      expect(appClaims(outcome.claims)).toEqual({ ...claims, sessionCheckFailed: true })
    })

    it('API へのアクセスには JSON の 503 を返し、Cookie は削除しない', async () => {
      const res = await runProxy('/api/tasks', await cookieFor(validClaims()))

      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ error: UNAVAILABLE_MESSAGE })
      expect((await sessionCookieOutcome(res)).kind).toBe('reissued')
    })

    it.each(['/docs', '/login'])('セッションの要らない %s は通し、Cookie は削除しない', async (pathname) => {
      const res = await runProxy(pathname, await cookieFor(validClaims()))

      expect(passedThrough(res)).toBe(true)
      expect((await sessionCookieOutcome(res)).kind).toBe('reissued')
    })

    it('503 と一緒に返した Cookie は、DB が戻れば通る', async () => {
      const failed = await sessionCookieOutcome(await runProxy('/inbox', await cookieFor(validClaims())))
      if (failed.kind !== 'reissued') throw new Error('expected a reissued cookie')
      mocks.usersFindFirst.mockResolvedValue(dbUser)

      const res = await runProxy('/inbox', failed.cookie)

      expect(passedThrough(res)).toBe(true)
    })
  })
})
