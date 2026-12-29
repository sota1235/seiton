import { describe, it, expect } from 'vitest'
import { contentSecurityPolicy, securityHeaders } from './security-headers'

/** ポリシーを { ディレクティブ名: 読み込み元の配列 } に分解する */
function parsePolicy(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split(';').map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/)
      return [name, sources]
    }),
  )
}

describe('contentSecurityPolicy', () => {
  const production = parsePolicy(contentSecurityPolicy({ isDevelopment: false }))
  const development = parsePolicy(contentSecurityPolicy({ isDevelopment: true }))

  it('読み込み元の既定を自分自身に限定する', () => {
    expect(production['default-src']).toEqual(["'self'"])
  })

  it('他のサイトへの埋め込み・プラグイン・<base> の差し替えを禁止する', () => {
    expect(production['frame-ancestors']).toEqual(["'none'"])
    expect(production['object-src']).toEqual(["'none'"])
    expect(production['base-uri']).toEqual(["'self'"])
  })

  it('外部のスクリプト・接続先・画像・フォントを許可しない', () => {
    for (const name of ['script-src', 'connect-src', 'img-src', 'font-src', 'style-src']) {
      const external = (production[name] ?? []).filter((source) => /^(https?:|wss?:|\*)/.test(source))
      expect(external, name).toEqual([])
    }
  })

  it('フォームの送信先は自分自身と Google のサインイン画面だけ', () => {
    expect(production['form-action']).toEqual(["'self'", 'https://accounts.google.com'])
  })

  it('本番では eval を許可しない', () => {
    expect(production['script-src']).not.toContain("'unsafe-eval'")
  })

  it('開発時だけ eval を許可する（React の Fast Refresh が使う）', () => {
    expect(development['script-src']).toContain("'unsafe-eval'")
    // それ以外は本番と同じ
    expect({ ...development, 'script-src': production['script-src'] }).toEqual(production)
  })

  it('ヘッダーの値として壊れない（改行や連続したセミコロンを含まない）', () => {
    const policy = contentSecurityPolicy({ isDevelopment: false })
    expect(policy).not.toMatch(/[\r\n]/)
    expect(policy).not.toMatch(/;\s*;/)
    expect(policy.endsWith(';')).toBe(false)
  })
})

describe('securityHeaders', () => {
  const headers = new Map(securityHeaders({ isDevelopment: false }).map(({ key, value }) => [key, value]))

  it('CSP と、ブラウザの保護機能を有効にするヘッダーを返す', () => {
    expect(headers.get('Content-Security-Policy')).toBe(contentSecurityPolicy({ isDevelopment: false }))
    expect(headers.get('X-Frame-Options')).toBe('DENY')
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(headers.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()')
  })

  it('HSTS は 1 年で、サブドメインには広げない', () => {
    expect(headers.get('Strict-Transport-Security')).toBe('max-age=31536000')
  })

  it('同じヘッダーを重複して返さない', () => {
    const keys = securityHeaders({ isDevelopment: false }).map(({ key }) => key.toLowerCase())
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('開発時は CSP だけが変わる', () => {
    const dev = new Map(securityHeaders({ isDevelopment: true }).map(({ key, value }) => [key, value]))
    expect(dev.get('Content-Security-Policy')).toBe(contentSecurityPolicy({ isDevelopment: true }))
    for (const [key, value] of headers) {
      if (key !== 'Content-Security-Policy') expect(dev.get(key), key).toBe(value)
    }
  })
})
