import { describe, expect, it } from 'vitest'
import {
  API_TOKEN_PREFIX,
  CLI_ACCESS_TOKEN_PREFIX,
  CLI_REFRESH_TOKEN_PREFIX,
  isApiTokenFormat,
  isBearerTokenFormat,
  parseApiTokenHeader,
} from './api-token'

const TOKEN = `${API_TOKEN_PREFIX}${'a'.repeat(43)}`

describe('parseApiTokenHeader', () => {
  it('Bearer の API トークンを取り出す（スキームの大文字小文字は問わない）', () => {
    expect(parseApiTokenHeader(`Bearer ${TOKEN}`)).toBe(TOKEN)
    expect(parseApiTokenHeader(`bearer ${TOKEN}`)).toBe(TOKEN)
  })

  it('CLI のアクセストークンも取り出すが、リフレッシュトークンは受け付けない', () => {
    const accessToken = `${CLI_ACCESS_TOKEN_PREFIX}${'a'.repeat(43)}`
    expect(parseApiTokenHeader(`Bearer ${accessToken}`)).toBe(accessToken)
    expect(parseApiTokenHeader(`Bearer ${CLI_REFRESH_TOKEN_PREFIX}${'a'.repeat(86)}`)).toBeNull()
  })

  it('形式が崩れていてもプレフィックスがあれば返す（認証側で TOKEN_INVALID にする）', () => {
    expect(parseApiTokenHeader('Bearer seiton_pat_short')).toBe('seiton_pat_short')
  })

  it.each([null, undefined, '', 'Bearer ', 'Bearer other-secret', `Basic ${TOKEN}`, TOKEN])(
    'API トークンでなければ null（%s）',
    (value) => {
      expect(parseApiTokenHeader(value)).toBeNull()
    },
  )
})

describe('isApiTokenFormat', () => {
  it('プレフィックス + 43 文字の base64url だけを受け付ける', () => {
    expect(isApiTokenFormat(TOKEN)).toBe(true)
    expect(isApiTokenFormat(`${TOKEN}a`)).toBe(false)
    expect(isApiTokenFormat(TOKEN.slice(0, -1))).toBe(false)
    expect(isApiTokenFormat(`${API_TOKEN_PREFIX}${'+'.repeat(43)}`)).toBe(false)
  })
})

describe('isBearerTokenFormat', () => {
  it('API トークンと CLI のアクセストークンだけを受け付ける', () => {
    expect(isBearerTokenFormat(TOKEN)).toBe(true)
    expect(isBearerTokenFormat(`${CLI_ACCESS_TOKEN_PREFIX}${'a'.repeat(43)}`)).toBe(true)
    expect(isBearerTokenFormat(`${CLI_REFRESH_TOKEN_PREFIX}${'a'.repeat(43)}`)).toBe(false)
  })
})
