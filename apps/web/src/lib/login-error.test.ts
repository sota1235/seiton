import { describe, it, expect } from 'vitest'
import {
  ACCOUNT_DEACTIVATED_ERROR,
  WORKSPACE_ACCOUNT_REQUIRED_ERROR,
  loginErrorMessage,
} from './login-error'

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

  it('無効化されたユーザーを拒否したときは、理由と問い合わせ先を案内する', () => {
    const message = loginErrorMessage(ACCOUNT_DEACTIVATED_ERROR)

    expect(message).toContain('このアカウントは無効化されている')
    expect(message).toContain('組織の管理者')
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
