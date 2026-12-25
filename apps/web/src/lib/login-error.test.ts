import { describe, it, expect } from 'vitest'
import { WORKSPACE_ACCOUNT_REQUIRED_ERROR, loginErrorMessage } from './login-error'

describe('loginErrorMessage', () => {
  it('error が無ければ何も表示しない', () => {
    expect(loginErrorMessage(undefined)).toBeNull()
    expect(loginErrorMessage('')).toBeNull()
    expect(loginErrorMessage([])).toBeNull()
  })

  it('個人の Google アカウントを拒否したときは、使えるアカウントを案内する', () => {
    const message = loginErrorMessage(WORKSPACE_ACCOUNT_REQUIRED_ERROR)

    expect(message).toContain('個人の Google アカウントではサインインできません')
    expect(message).toContain('Google Workspace')
  })

  it('Auth.js が付けるその他のコードは、汎用の文言にする', () => {
    expect(loginErrorMessage('OAuthCallbackError')).toBe(
      'サインインできませんでした。もう一度お試しください。',
    )
  })

  it('URL の値をそのまま表示しない', () => {
    const message = loginErrorMessage('<script>alert(1)</script>')

    expect(message).toBe('サインインできませんでした。もう一度お試しください。')
  })

  it('プロトタイプ由来のキーを文言として拾わない', () => {
    for (const key of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(loginErrorMessage(key)).toBe('サインインできませんでした。もう一度お試しください。')
    }
  })

  it('同じクエリが複数あるときは最初の値で判定する', () => {
    expect(loginErrorMessage([WORKSPACE_ACCOUNT_REQUIRED_ERROR, 'other'])).toContain(
      '個人の Google アカウント',
    )
  })
})
