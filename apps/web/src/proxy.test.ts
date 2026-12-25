import { describe, it, expect, vi } from 'vitest'

// proxy.ts は Auth.js の初期化（@/lib/auth）を読み込む。matcher の検査には不要なので差し替える
vi.mock('@/lib/auth', () => ({ auth: (handler: unknown) => handler }))

import type { Session } from 'next-auth'
import { NextRequest } from 'next/server'
import proxy, { config } from './proxy'

/**
 * matcher は「セッションが無ければ /login へリダイレクトする」処理の対象パスを決める。
 * Next.js は matcher をパス全体に対する正規表現として評価するため、同じ形で確かめる
 *（実際のサーバーでの挙動は e2e/internal-api.spec.ts と e2e/auth.spec.ts が確かめる）。
 */
function isGuardedBySession(pathname: string): boolean {
  return config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(pathname))
}

describe('proxy の matcher', () => {
  it.each([
    '/api/internal/teams',
    '/api/internal/credential-options',
    '/api/internal/enrichment',
    '/api/internal/send-dm',
    '/api/internal/locations/loc-1',
  ])('Internal API（%s）はセッションのリダイレクト対象にしない', (pathname) => {
    // slack-app はセッション Cookie を持たない。対象に含めると /login へ飛ばされ、一切呼べなくなる
    expect(isGuardedBySession(pathname)).toBe(false)
  })

  it.each(['/api/auth/session', '/api/auth/callback/google', '/api/health'])(
    '%s はこれまでどおり対象にしない',
    (pathname) => {
      expect(isGuardedBySession(pathname)).toBe(false)
    },
  )

  it.each([
    '/inbox',
    '/inventory',
    '/teams',
    '/api/teams',
    '/api/inventory/credentials',
    '/api/integrations',
    '/api/tasks',
    // Internal API に見える名前でも、/api/internal/ の配下でなければ対象のまま
    '/api/internal',
    '/api/internal-tools/export',
    '/api/internals/teams',
    '/internal/teams',
    '/api/teams/api/internal/x',
  ])('%s はセッションが必要なまま', (pathname) => {
    expect(isGuardedBySession(pathname)).toBe(true)
  })
})

/** Auth.js がセッションを読んだ結果（req.auth）を載せて、proxy の本体を呼ぶ */
async function runProxy(pathname: string, session: Session | null): Promise<Response | undefined> {
  const req = new NextRequest(`http://localhost${pathname}`) as NextRequest & { auth: Session | null }
  req.auth = session
  const handler = proxy as unknown as (req: NextRequest) => Response | undefined | Promise<Response | undefined>
  return handler(req)
}

const SIGNED_IN = {
  user: { id: 'user-1', organizationId: 'org-1', role: 'member', name: 'User', email: 'user@example.com' },
  expires: '2027-01-01T00:00:00.000Z',
} as Session

/** DB と照らし合わせられなかったセッション（src/lib/session-token.ts の sessionCallback が作る形） */
const CHECK_UNAVAILABLE = {
  user: { id: '', organizationId: '', role: 'member', name: 'User', email: 'user@example.com' },
  expires: '2027-01-01T00:00:00.000Z',
  error: 'SessionCheckUnavailable',
} as Session

describe('proxy のセッションの扱い', () => {
  it('サインイン済みなら、そのまま通す', async () => {
    expect(await runProxy('/inbox', SIGNED_IN)).toBeUndefined()
    expect(await runProxy('/api/tasks', SIGNED_IN)).toBeUndefined()
  })

  it.each(['/inbox', '/api/tasks'])('セッションが無ければ %s はログイン画面へ転送する', async (pathname) => {
    const res = await runProxy(pathname, null)

    expect(res?.status).toBe(307)
    expect(res?.headers.get('location')).toBe('http://localhost/login')
  })

  it.each(['/login', '/docs', '/docs/integrations/github'])('セッションが無くても %s は通す', async (pathname) => {
    expect(await runProxy(pathname, null)).toBeUndefined()
  })

  it('サインイン済みでログイン画面を開いたら、インボックスへ転送する', async () => {
    const res = await runProxy('/login', SIGNED_IN)

    expect(res?.status).toBe(307)
    expect(res?.headers.get('location')).toBe('http://localhost/inbox')
  })

  describe('セッションを DB と照らし合わせられなかったとき', () => {
    it('画面へのアクセスには、ログイン画面へ転送せず 503 を返す', async () => {
      // Cookie は有効なままのため、サインインし直しても解決しない。時間を置いてやり直してもらう
      const res = await runProxy('/inbox', CHECK_UNAVAILABLE)

      expect(res?.status).toBe(503)
      expect(res?.headers.get('location')).toBeNull()
      expect(res?.headers.get('retry-after')).toBe('5')
      expect(res?.headers.get('cache-control')).toBe('no-store')
      expect(res?.headers.get('content-type')).toBe('text/plain; charset=utf-8')
      expect(await res?.text()).toBe(
        'サインインの状態を確認できませんでした。しばらくしてからもう一度お試しください。',
      )
    })

    it('API へのアクセスには、画面がそのまま表示できる JSON のエラーで 503 を返す', async () => {
      const res = await runProxy('/api/tasks', CHECK_UNAVAILABLE)

      expect(res?.status).toBe(503)
      expect(res?.headers.get('retry-after')).toBe('5')
      expect(await res?.json()).toEqual({
        error: 'サインインの状態を確認できませんでした。しばらくしてからもう一度お試しください。',
      })
    })

    it.each(['/docs', '/docs/integrations/github'])('セッションの要らない %s は通す', async (pathname) => {
      expect(await runProxy(pathname, CHECK_UNAVAILABLE)).toBeUndefined()
    })

    it('ログイン画面は、サインイン済みとして転送せずに表示する', async () => {
      expect(await runProxy('/login', CHECK_UNAVAILABLE)).toBeUndefined()
    })
  })
})
