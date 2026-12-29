import { describe, expect, it } from 'vitest'
import { decidePageAccess } from './page-access'

const visitor = (pathname: string, hasApiToken = false) =>
  decidePageAccess({ pathname, isLoggedIn: false, hasApiToken })
const user = (pathname: string) => decidePageAccess({ pathname, isLoggedIn: true, hasApiToken: false })

describe('decidePageAccess', () => {
  it.each(['/', '/inbox', '/settings/organization', '/cli/authorize'])(
    '未ログインで %s を開くと、ログイン画面へ送る',
    (pathname) => {
      expect(visitor(pathname)).toBe('redirect_to_login')
    },
  )

  // 画面の fetch はリダイレクトを追う。ログイン画面（200）が返ると、画面は保存できたと受け取ってしまう
  it.each(['/api/tasks', '/api/cli/auth/authorize', '/api/'])(
    '未ログインの API %s は、ログイン画面へ送らずに 401 で断る',
    (pathname) => {
      expect(visitor(pathname)).toBe('unauthorized')
    },
  )

  it.each(['/login', '/docs', '/docs/integrations/github', '/api/internal/teams', '/api/cli/auth/exchange', '/api/cli/auth/refresh', '/api/cli/auth/revoke'])(
    '%s は未ログインでも通す',
    (pathname) => {
      expect(visitor(pathname)).toBe('pass')
    },
  )

  it.each(['/docs-internal', '/loginx', '/Docs', '/api', '/apis/tasks'])(
    '公開している画面や API に似た %s は通さず、画面としてログイン画面へ送る',
    (pathname) => {
      expect(visitor(pathname)).toBe('redirect_to_login')
    },
  )

  it.each(['/api/internal', '/api/cli/auth/exchange/x'])('公開している API に似た %s は通さない', (pathname) => {
    expect(visitor(pathname)).toBe('unauthorized')
  })

  it('API トークンのヘッダで通すのは API だけで、画面は通さない', () => {
    expect(visitor('/api/tasks', true)).toBe('pass')
    expect(visitor('/inbox', true)).toBe('redirect_to_login')
  })

  it('ログイン済みなら画面も API も通し、ログイン画面からは移動させる', () => {
    expect(user('/inbox')).toBe('pass')
    expect(user('/api/tasks')).toBe('pass')
    expect(user('/login')).toBe('redirect_from_login')
  })
})
