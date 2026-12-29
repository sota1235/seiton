import { describe, expect, it } from 'vitest'
import { decidePageAccess } from './page-access'

const visitor = (pathname: string, hasApiToken = false) =>
  decidePageAccess({ pathname, isLoggedIn: false, hasApiToken })
const user = (pathname: string) => decidePageAccess({ pathname, isLoggedIn: true, hasApiToken: false })

describe('decidePageAccess', () => {
  it.each(['/', '/inbox', '/settings/organization', '/cli/authorize', '/api/tasks'])(
    '未ログインで %s を開くと、ログイン画面へ送る',
    (pathname) => {
      expect(visitor(pathname)).toBe('redirect_to_login')
    },
  )

  it.each(['/login', '/docs', '/docs/integrations/github', '/api/internal/teams', '/api/cli/auth/exchange', '/api/cli/auth/refresh', '/api/cli/auth/revoke'])(
    '%s は未ログインでも通す',
    (pathname) => {
      expect(visitor(pathname)).toBe('pass')
    },
  )

  it.each(['/docs-internal', '/loginx', '/Docs', '/api/internal', '/api/cli/auth/exchange/x'])(
    '公開しているパスに似た %s は通さない',
    (pathname) => {
      expect(visitor(pathname)).toBe('redirect_to_login')
    },
  )

  it('API トークンのヘッダで通すのは API だけで、画面は通さない', () => {
    expect(visitor('/api/tasks', true)).toBe('pass')
    expect(visitor('/inbox', true)).toBe('redirect_to_login')
  })

  it('ログイン済みなら画面を通し、ログイン画面からは移動させる', () => {
    expect(user('/inbox')).toBe('pass')
    expect(user('/login')).toBe('redirect_from_login')
  })
})
