import { describe, it, expect } from 'vitest'
import {
  ANTHROPIC_ADMIN_API_KEY_MAX_LENGTH,
  anthropicPartialKeyHint,
  normalizeAnthropicAdminApiKey,
  normalizeAnthropicAdminApiKeyDetailed,
} from './anthropic-admin-key'

const VALID_KEY = `sk-ant-admin01-${'A'.repeat(40)}bcd_-xyz0`

describe('normalizeAnthropicAdminApiKeyDetailed', () => {
  it('前後の空白・改行を落として受理する', () => {
    expect(normalizeAnthropicAdminApiKeyDetailed(`  ${VALID_KEY}\n`)).toEqual({ ok: true, key: VALID_KEY })
  })

  it('通常の API キー（sk-ant-api…）は not_admin_key で弾く', () => {
    expect(normalizeAnthropicAdminApiKeyDetailed(`sk-ant-api03-${'A'.repeat(40)}`)).toEqual({
      ok: false,
      error: 'not_admin_key',
    })
  })

  it('プレフィックスが違う・文字種が違う・短すぎる値は invalid_format', () => {
    expect(normalizeAnthropicAdminApiKeyDetailed('ops_abcdefghijklmnopqrstuvwxyz')).toEqual({
      ok: false,
      error: 'invalid_format',
    })
    expect(normalizeAnthropicAdminApiKeyDetailed('sk-ant-admin01-broken key with spaces')).toEqual({
      ok: false,
      error: 'invalid_format',
    })
    expect(normalizeAnthropicAdminApiKeyDetailed('sk-ant-admin01-short')).toEqual({
      ok: false,
      error: 'invalid_format',
    })
  })

  it('上限を超える長さは too_long', () => {
    const key = `sk-ant-admin01-${'A'.repeat(ANTHROPIC_ADMIN_API_KEY_MAX_LENGTH)}`
    expect(normalizeAnthropicAdminApiKeyDetailed(key)).toEqual({ ok: false, error: 'too_long' })
  })

  it('normalizeAnthropicAdminApiKey は不正な値に null を返す', () => {
    expect(normalizeAnthropicAdminApiKey(` ${VALID_KEY} `)).toBe(VALID_KEY)
    expect(normalizeAnthropicAdminApiKey('nope')).toBeNull()
  })
})

describe('anthropicPartialKeyHint', () => {
  it('Console と同じ「プレフィックス + 先頭 3 文字 + ... + 末尾 4 文字」を返す', () => {
    expect(anthropicPartialKeyHint('sk-ant-admin01-R2Dabcdefghijklmnopqrstuvwxyz0123456789igAA')).toBe(
      'sk-ant-admin01-R2D...igAA',
    )
    expect(anthropicPartialKeyHint('sk-ant-api03-XYZabcdefghijklmnopqrstuvwxyz0123456789ABCD')).toBe(
      'sk-ant-api03-XYZ...ABCD',
    )
  })

  it('前後の空白を無視する', () => {
    expect(anthropicPartialKeyHint(` ${VALID_KEY}\n`)).toBe(anthropicPartialKeyHint(VALID_KEY))
  })

  it('キーの形式でない値や短すぎる値は null', () => {
    expect(anthropicPartialKeyHint('not-a-key')).toBeNull()
    expect(anthropicPartialKeyHint('sk-ant-admin01-abc')).toBeNull()
  })

  it('ヒントにキー本体の大部分は含まれない', () => {
    const hint = anthropicPartialKeyHint(VALID_KEY)!
    expect(hint.length).toBeLessThan(30)
    expect(VALID_KEY).not.toContain(hint)
  })
})
