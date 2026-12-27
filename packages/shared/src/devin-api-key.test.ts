import { describe, expect, it } from 'vitest'
import {
  DEVIN_API_KEY_MAX_LENGTH,
  devinApiKeyFingerprint,
  normalizeDevinApiKeyDetailed,
  normalizeDevinOrganizationId,
} from './devin-api-key'

const KEY = `cog_${'a1B2'.repeat(10)}`

describe('normalizeDevinApiKeyDetailed', () => {
  it('前後の空白・改行を落として受け付ける', () => {
    expect(normalizeDevinApiKeyDetailed(` ${KEY}\n`)).toEqual({ ok: true, key: KEY })
  })

  it.each([
    ['旧形式の service キー', `apk_${'a'.repeat(40)}`, 'legacy_key'],
    ['旧形式の個人キー', `apk_user_${'a'.repeat(40)}`, 'legacy_key'],
    ['接頭辞がない', 'a'.repeat(40), 'invalid_format'],
    ['短すぎる', 'cog_abc', 'invalid_format'],
    ['途中に空白がある', `cog_${'a'.repeat(20)} ${'b'.repeat(20)}`, 'invalid_format'],
    ['長すぎる', `cog_${'a'.repeat(DEVIN_API_KEY_MAX_LENGTH)}`, 'too_long'],
  ])('%s キーを拒否する', (_label, input, error) => {
    expect(normalizeDevinApiKeyDetailed(input)).toEqual({ ok: false, error })
  })
})

describe('normalizeDevinOrganizationId', () => {
  it('org- で始まる ID を受け付ける', () => {
    expect(normalizeDevinOrganizationId(' org-abc123def456 ')).toBe('org-abc123def456')
  })

  it.each(['', 'abc123', 'org-', 'org-abc/../x', `org-${'a'.repeat(100)}`])('%j を拒否する', (input) => {
    expect(normalizeDevinOrganizationId(input)).toBeNull()
  })
})

describe('devinApiKeyFingerprint', () => {
  it('表記ゆれに依存せず、identifier_hint に収まる 44 文字を返す', () => {
    const fingerprint = devinApiKeyFingerprint(KEY)
    expect(fingerprint).toHaveLength(44)
    expect(devinApiKeyFingerprint(`${KEY}\n`)).toBe(fingerprint)
    expect(devinApiKeyFingerprint(`${KEY}x`)).not.toBe(fingerprint)
  })

  it('形式が不正なキーは null', () => {
    expect(devinApiKeyFingerprint('broken')).toBeNull()
  })
})
