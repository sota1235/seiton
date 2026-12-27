import { describe, expect, it, vi } from 'vitest'
import { cliAuthorizeQuerySchema, cliCallbackUrl, cliIapServiceAccount } from './cli-auth'

const valid = { port: '51234', state: 's'.repeat(22), code_challenge: 'c'.repeat(43), v: '2' }

describe('cliAuthorizeQuerySchema', () => {
  it('ポートを数値にして返す', () => {
    expect(cliAuthorizeQuerySchema.parse(valid)).toEqual({ ...valid, port: 51234 })
  })

  it.each([
    { port: '80' },
    { port: '65536' },
    { port: '1234@evil.example' },
    { port: undefined },
    { port: ['51234', '51235'] },
    { state: 'short' },
    { state: `${'s'.repeat(20)}&code=x` },
    { code_challenge: 'c'.repeat(42) },
    // リフレッシュトークンを扱えない CLI 0.1.0
    { v: undefined },
  ])('不正な値は拒否する（%j）', (override) => {
    expect(cliAuthorizeQuerySchema.safeParse({ ...valid, ...override }).success).toBe(false)
  })
})

describe('cliCallbackUrl', () => {
  it('ホストは 127.0.0.1 に固定する', () => {
    expect(cliCallbackUrl(51234, { code: 'abc', state: 'xyz' })).toBe(
      'http://127.0.0.1:51234/callback?code=abc&state=xyz',
    )
    expect(
      cliCallbackUrl(51234, { code: 'abc', state: 'xyz', iap_service_account: 'cli@example.iam.gserviceaccount.com' }),
    ).toBe(
      'http://127.0.0.1:51234/callback?code=abc&state=xyz&iap_service_account=cli%40example.iam.gserviceaccount.com',
    )
  })
})

describe('cliIapServiceAccount', () => {
  it.each([undefined, '', ' '])('未設定なら null（%j）', (value) => {
    expect(cliIapServiceAccount({ CLI_IAP_SERVICE_ACCOUNT: value })).toBeNull()
  })

  it('設定されたサービスアカウントを返す', () => {
    const email = 'seiton-cli-iap@example.iam.gserviceaccount.com'
    expect(cliIapServiceAccount({ CLI_IAP_SERVICE_ACCOUNT: `${email}\n` })).toBe(email)
  })

  it('サービスアカウントでない値は、記録を残して無視する', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(cliIapServiceAccount({ CLI_IAP_SERVICE_ACCOUNT: 'alice@example.com' })).toBeNull()
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
  })
})
