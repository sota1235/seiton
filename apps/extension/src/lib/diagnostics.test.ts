import { describe, it, expect, vi } from 'vitest'
import { runDiagnostics, formatDiagnostics, summarizeCookies, type DiagnosticsDeps } from './diagnostics'

function cookie(overrides: Partial<chrome.cookies.Cookie>): chrome.cookies.Cookie {
  return {
    name: 'x',
    value: 'SECRET-VALUE-MUST-NOT-LEAK',
    domain: 'seiton.example.com',
    hostOnly: true,
    path: '/',
    secure: true,
    httpOnly: true,
    session: false,
    sameSite: 'no_restriction',
    storeId: '0',
    ...overrides,
  } as chrome.cookies.Cookie
}

function deps(overrides: Partial<DiagnosticsDeps> = {}): DiagnosticsDeps {
  return {
    fetchFn: vi.fn().mockResolvedValue(
      new Response('{"error":"Unauthorized"}', { status: 401, headers: { 'content-type': 'application/json' } }),
    ),
    permissionsContains: vi.fn().mockResolvedValue(true),
    getCookies: vi.fn().mockResolvedValue([]),
    extensionVersion: '0.0.2',
    extensionOrigin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    now: () => 1_000_000,
    ...overrides,
  }
}

describe('summarizeCookies', () => {
  it('名前と属性だけを返し、値は含めない', () => {
    const result = summarizeCookies(
      [
        cookie({ name: 'GCP_IAAP_AUTH_TOKEN_abcdef0123456789', partitionKey: { topLevelSite: 'https://example.com' }, expirationDate: 4_600 }),
        cookie({ name: '__Secure-authjs.session-token', expirationDate: undefined }),
      ],
      1_000_000,
    )

    expect(result).toEqual([
      { name: 'GCP_IAAP_AUTH_TOKEN_abcd…', secure: true, httpOnly: true, sameSite: 'no_restriction', partitioned: true, expiresInMinutes: 60 },
      { name: '__Secure-authjs.session-…', secure: true, httpOnly: true, sameSite: 'no_restriction', partitioned: false, expiresInMinutes: null },
    ])
    expect(JSON.stringify(result)).not.toContain('SECRET-VALUE')
  })
})

describe('runDiagnostics', () => {
  it('fetch の例外を EXCEPTION として記録し、レポート全体を組み立てる', async () => {
    const d = deps({ fetchFn: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) })

    const report = await runDiagnostics('https://seiton.example.com', d)
    const text = formatDiagnostics(report)

    expect(report.health).toEqual({ kind: 'error', name: 'TypeError', message: 'Failed to fetch' })
    expect(d.fetchFn).toHaveBeenCalledWith(
      'https://seiton.example.com/api/extension/session',
      expect.objectContaining({ credentials: 'include', redirect: 'manual' }),
    )
    expect(text).toContain('extensionOrigin: chrome-extension://abcdefghijklmnopabcdefghijklmnop')
    expect(text).toContain('hostPermission: granted')
    expect(text).toContain('EXCEPTION TypeError: Failed to fetch')
    expect(text).toContain('cookies: (none visible to the extension)')
  })

  it('IAP 生成ヘッダと opaqueredirect を記録する', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('Forbidden', { status: 403, headers: { 'content-type': 'text/plain', 'x-goog-iap-generated-response': 'true' } }),
      )
      .mockResolvedValueOnce({ type: 'opaqueredirect', status: 0, headers: new Headers() } as unknown as Response)

    const text = formatDiagnostics(await runDiagnostics('https://seiton.example.com', deps({ fetchFn })))

    expect(text).toContain('GET /api/health (no cookies): type=basic status=403 iap=true')
    expect(text).toContain('GET /api/extension/session (with cookies): type=opaqueredirect status=0 iap=false')
  })

  it('成功した応答の本文（氏名・メールアドレスを含む）は載せず、エラーの本文だけを載せる', async () => {
    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const ok = deps({ fetchFn: vi.fn().mockImplementation(async () => json({ user: { email: 'alice@example.com' } }, 200)) })
    const failed = deps({ fetchFn: vi.fn().mockImplementation(async () => json({ code: 'ORIGIN_NOT_ALLOWED' }, 403)) })

    expect(formatDiagnostics(await runDiagnostics('https://seiton.example.com', ok))).not.toContain('alice@example.com')
    expect(formatDiagnostics(await runDiagnostics('https://seiton.example.com', failed))).toContain('ORIGIN_NOT_ALLOWED')
  })
})
