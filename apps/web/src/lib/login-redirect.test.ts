import { describe, expect, it } from 'vitest'
import { loginRedirectTarget } from './login-redirect'

describe('loginRedirectTarget', () => {
  it('CLI の承認画面へはクエリごと戻す', () => {
    expect(loginRedirectTarget('/cli/authorize?port=1234&state=abc')).toBe('/cli/authorize?port=1234&state=abc')
  })

  it.each([
    undefined,
    null,
    '',
    '/users',
    'https://evil.example/cli/authorize?port=1',
    '//evil.example/cli/authorize?port=1',
    '/cli/authorize/../../users?x',
    '/cli/authorize.evil?x',
    ['/cli/authorize?port=1'],
  ])('それ以外は既定の画面にする（%s）', (value) => {
    expect(loginRedirectTarget(value)).toBe('/inbox')
  })
})
