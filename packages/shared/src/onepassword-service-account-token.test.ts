import { describe, expect, it } from 'vitest'
import {
  ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_MAX_LENGTH,
  normalizeOnePasswordServiceAccountToken,
  normalizeOnePasswordServiceAccountTokenDetailed,
  onepasswordAccountUrlFromToken,
  onepasswordServiceAccountTokenFingerprint,
} from './onepassword-service-account-token'

const VALID_TOKEN = `ops_${'A'.repeat(40)}`

describe('normalizeOnePasswordServiceAccountTokenDetailed', () => {
  it('正しい形式のトークンをそのまま受け付ける', () => {
    expect(normalizeOnePasswordServiceAccountTokenDetailed(VALID_TOKEN)).toEqual({
      ok: true,
      token: VALID_TOKEN,
    })
  })

  it('前後の空白・改行を落として受け付ける', () => {
    expect(normalizeOnePasswordServiceAccountTokenDetailed(`  ${VALID_TOKEN}\n`)).toEqual({
      ok: true,
      token: VALID_TOKEN,
    })
  })

  it('base64 のパディング・url-safe 文字を含むトークンを受け付ける', () => {
    // NOTE: 実トークンに似せない（JWT 風の文字列はシークレットスキャナが誤検知する）
    const token = 'ops_DUMMYtokenDUMMYtoken0123-_=='
    expect(normalizeOnePasswordServiceAccountTokenDetailed(token).ok).toBe(true)
  })

  it('ops_ プレフィックスのない値は invalid_format', () => {
    expect(normalizeOnePasswordServiceAccountTokenDetailed('A'.repeat(44))).toEqual({
      ok: false,
      error: 'invalid_format',
    })
  })

  it('短すぎる値（別の値の貼り付け）は invalid_format', () => {
    expect(normalizeOnePasswordServiceAccountTokenDetailed('ops_short')).toEqual({
      ok: false,
      error: 'invalid_format',
    })
  })

  it('長すぎる値は too_long', () => {
    const token = `ops_${'A'.repeat(ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_MAX_LENGTH)}`
    expect(normalizeOnePasswordServiceAccountTokenDetailed(token)).toEqual({
      ok: false,
      error: 'too_long',
    })
  })

  it('空文字は invalid_format', () => {
    expect(normalizeOnePasswordServiceAccountTokenDetailed('')).toEqual({
      ok: false,
      error: 'invalid_format',
    })
  })
})

describe('onepasswordServiceAccountTokenFingerprint', () => {
  it('SHA-256 base64（44 文字）を返す', () => {
    const fingerprint = onepasswordServiceAccountTokenFingerprint(VALID_TOKEN)
    expect(fingerprint).toHaveLength(44)
  })

  it('表記ゆれ（前後の空白）があっても同じ値になる', () => {
    expect(onepasswordServiceAccountTokenFingerprint(` ${VALID_TOKEN} `)).toBe(
      onepasswordServiceAccountTokenFingerprint(VALID_TOKEN),
    )
  })

  it('異なるトークンは異なる値になる', () => {
    expect(onepasswordServiceAccountTokenFingerprint(`ops_${'B'.repeat(40)}`)).not.toBe(
      onepasswordServiceAccountTokenFingerprint(VALID_TOKEN),
    )
  })

  it('正規化できないトークンは null', () => {
    expect(onepasswordServiceAccountTokenFingerprint('not-a-token')).toBeNull()
  })

  it('normalizeOnePasswordServiceAccountToken は不正な値に null を返す', () => {
    expect(normalizeOnePasswordServiceAccountToken('not-a-token')).toBeNull()
    expect(normalizeOnePasswordServiceAccountToken(VALID_TOKEN)).toBe(VALID_TOKEN)
  })
})

describe('onepasswordAccountUrlFromToken', () => {
  const tokenOf = (payload: unknown) => `ops_${Buffer.from(JSON.stringify(payload)).toString('base64url')}`

  it('サインインアドレスをアカウント URL にする', () => {
    expect(onepasswordAccountUrlFromToken(tokenOf({ signInAddress: 'example.1password.com' }))).toBe(
      'https://example.1password.com',
    )
  })

  it.each([
    ['JSON でない', VALID_TOKEN],
    ['サインインアドレスがない', tokenOf({ email: 'dummy@example.com' })],
    ['サインインアドレスが文字列でない', tokenOf({ signInAddress: { host: 'example.com' } })],
    ['https でない', tokenOf({ signInAddress: 'http://example.1password.com' })],
    ['トークンの形式でない', 'not-a-token'],
  ])('%s場合は null', (_label, token) => {
    expect(onepasswordAccountUrlFromToken(token)).toBeNull()
  })
})
