import { describe, expect, it } from 'vitest'
import { cliAuthorizeQuerySchema, cliCallbackUrl } from './cli-auth'

const valid = { port: '51234', state: 's'.repeat(22), code_challenge: 'c'.repeat(43) }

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
  ])('不正な値は拒否する（%j）', (override) => {
    expect(cliAuthorizeQuerySchema.safeParse({ ...valid, ...override }).success).toBe(false)
  })
})

describe('cliCallbackUrl', () => {
  it('ホストは 127.0.0.1 に固定する', () => {
    expect(cliCallbackUrl(51234, { code: 'abc', state: 'xyz' })).toBe(
      'http://127.0.0.1:51234/callback?code=abc&state=xyz',
    )
  })
})
