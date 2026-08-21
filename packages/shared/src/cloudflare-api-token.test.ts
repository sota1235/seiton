import { createHash } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import {
  CLOUDFLARE_API_TOKEN_MAX_LENGTH,
  cloudflareApiTokenFingerprint,
  normalizeCloudflareAccountId,
  normalizeCloudflareApiToken,
  normalizeCloudflareApiTokenDetailed,
} from './cloudflare-api-token'

// Cloudflare が発行する API トークンと同じ形式（40 文字の英数字・-・_）
const VALID_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_Ab'

describe('normalizeCloudflareApiTokenDetailed', () => {
  it('正しい形式のトークンをそのまま返す', () => {
    expect(normalizeCloudflareApiTokenDetailed(VALID_TOKEN)).toEqual({ ok: true, token: VALID_TOKEN })
  })

  it('前後の空白・改行を落として返す', () => {
    expect(normalizeCloudflareApiTokenDetailed(`  ${VALID_TOKEN}\n`)).toEqual({
      ok: true,
      token: VALID_TOKEN,
    })
  })

  it('長すぎるトークンは too_long を返す', () => {
    const tooLong = 'a'.repeat(CLOUDFLARE_API_TOKEN_MAX_LENGTH + 1)
    expect(normalizeCloudflareApiTokenDetailed(tooLong)).toEqual({ ok: false, error: 'too_long' })
  })

  it.each([
    ['空文字', ''],
    ['短すぎる値', 'abc123'],
    ['途中に空白を含む値', 'AbCdEfGhIj KlMnOpQrStUvWxYz0123456789-_A'],
    ['許可されない文字を含む値', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_A!'],
    ['日本語を含む値', 'トークンAbCdEfGhIjKlMnOpQrStUvWxYz012345'],
  ])('%s は invalid_format を返す', (_label, input) => {
    expect(normalizeCloudflareApiTokenDetailed(input)).toEqual({ ok: false, error: 'invalid_format' })
  })

  it('Global API Key（37 文字の 16 進数）は global_api_key を返す', () => {
    expect(normalizeCloudflareApiTokenDetailed('0123456789abcdef0123456789abcdef01234')).toEqual({
      ok: false,
      error: 'global_api_key',
    })
    // 大文字を含む 16 進数も同様に弾く
    expect(normalizeCloudflareApiTokenDetailed('0123456789ABCDEF0123456789abcdef01234')).toEqual({
      ok: false,
      error: 'global_api_key',
    })
  })

  it('16 進数のみでも 37 文字でなければ Global API Key とは判定しない', () => {
    // 40 文字の 16 進数は API トークンとしてあり得るため受理する
    const hex40 = 'abcdef0123456789abcdef0123456789abcdef01'
    expect(normalizeCloudflareApiTokenDetailed(hex40)).toEqual({ ok: true, token: hex40 })
  })
})

describe('normalizeCloudflareApiToken', () => {
  it('正規化できる場合はトークンを、できない場合は null を返す', () => {
    expect(normalizeCloudflareApiToken(` ${VALID_TOKEN} `)).toBe(VALID_TOKEN)
    expect(normalizeCloudflareApiToken('broken token')).toBeNull()
  })
})

describe('normalizeCloudflareAccountId', () => {
  it('32 文字の 16 進数を小文字に揃えて返す', () => {
    expect(normalizeCloudflareAccountId('0123456789ABCDEF0123456789abcdef')).toBe(
      '0123456789abcdef0123456789abcdef',
    )
  })

  it('前後の空白を落として返す', () => {
    expect(normalizeCloudflareAccountId(' 0123456789abcdef0123456789abcdef ')).toBe(
      '0123456789abcdef0123456789abcdef',
    )
  })

  it.each([
    ['短すぎる値', '0123456789abcdef'],
    ['長すぎる値', '0123456789abcdef0123456789abcdef00'],
    ['16 進数でない文字を含む値', '0123456789abcdxf0123456789abcdeg'],
    ['空文字', ''],
  ])('%s は null を返す', (_label, input) => {
    expect(normalizeCloudflareAccountId(input)).toBeNull()
  })
})

describe('cloudflareApiTokenFingerprint', () => {
  it('トークンの SHA-256 ハッシュ（base64・44 文字）を返す', () => {
    const expected = createHash('sha256').update(VALID_TOKEN).digest('base64')
    expect(cloudflareApiTokenFingerprint(VALID_TOKEN)).toBe(expected)
    expect(cloudflareApiTokenFingerprint(VALID_TOKEN)).toHaveLength(44)
  })

  it('前後の空白の有無で値が変わらない（正規化してからハッシュする）', () => {
    expect(cloudflareApiTokenFingerprint(` ${VALID_TOKEN}\n`)).toBe(
      cloudflareApiTokenFingerprint(VALID_TOKEN),
    )
  })

  it('正規化できないトークンは null を返す', () => {
    expect(cloudflareApiTokenFingerprint('broken token')).toBeNull()
  })
})
