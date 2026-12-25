import { describe, it, expect, vi } from 'vitest'

// proxy.ts は Auth.js の初期化（@/lib/auth）を読み込む。matcher の検査には不要なので差し替える
vi.mock('@/lib/auth', () => ({ auth: (handler: unknown) => handler }))

import { config } from './proxy'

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
