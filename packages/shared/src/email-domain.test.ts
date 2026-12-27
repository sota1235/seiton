import { describe, expect, it } from 'vitest'
import { ALLOWED_DOMAIN_MAX, normalizeEmailDomain, parseAllowedDomains } from './email-domain'

describe('normalizeEmailDomain', () => {
  it.each([
    ['example.com', 'example.com'],
    [' @Example.CO.jp ', 'example.co.jp'],
    ['xn--eckwd4c7c.xn--zckzah', 'xn--eckwd4c7c.xn--zckzah'],
  ])('%s を %s にそろえる', (input, expected) => {
    expect(normalizeEmailDomain(input)).toBe(expected)
  })

  it.each(['example', 'user@example.com', 'https://example.com', '-a.com', 'a..com', '*.example.com', `${'a.'.repeat(130)}com`])(
    '%s は受け付けない',
    (input) => {
      expect(normalizeEmailDomain(input)).toBeNull()
    },
  )
})

describe('parseAllowedDomains', () => {
  it('空行と重複を除いて並べる', () => {
    expect(parseAllowedDomains(['example.com', '', '@EXAMPLE.com', 'a.example'])).toEqual({
      domains: ['a.example', 'example.com'],
    })
  })

  it('空なら、許可するドメインなしとして扱う', () => {
    expect(parseAllowedDomains([''])).toEqual({ domains: [] })
  })

  it('形式の誤りは、どの行かが分かるように返す', () => {
    expect(parseAllowedDomains(['example.com', 'foo'])).toEqual({ error: expect.stringContaining('「foo」') })
  })

  it('フリーメールは許可できない', () => {
    expect(parseAllowedDomains(['Gmail.com'])).toEqual({ error: expect.stringContaining('gmail.com') })
  })

  it('上限を超えると拒否する', () => {
    const domains = Array.from({ length: ALLOWED_DOMAIN_MAX + 1 }, (_, i) => `d${i}.example.com`)
    expect(parseAllowedDomains(domains)).toEqual({ error: expect.stringContaining(`${ALLOWED_DOMAIN_MAX} 個まで`) })
  })
})
