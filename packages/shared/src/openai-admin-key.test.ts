import { describe, it, expect } from 'vitest'
import {
  OPENAI_ADMIN_API_KEY_MAX_LENGTH,
  normalizeOpenAIAdminApiKeyDetailed,
  openaiKeyHintsMatch,
  openaiPartialKeyHint,
  openaiRedactedValueToHint,
} from './openai-admin-key'

const VALID_KEY = `sk-admin-${'A'.repeat(40)}_-wxyz`

describe('normalizeOpenAIAdminApiKeyDetailed', () => {
  it('前後の空白・改行を落として受理する', () => {
    expect(normalizeOpenAIAdminApiKeyDetailed(`  ${VALID_KEY}\n`)).toEqual({ ok: true, key: VALID_KEY })
  })

  it.each(['sk-proj-', 'sk-svcacct-', 'sk-'])('通常の API キー（%s…）は not_admin_key で弾く', (prefix) => {
    expect(normalizeOpenAIAdminApiKeyDetailed(`${prefix}${'A'.repeat(40)}`)).toEqual({
      ok: false,
      error: 'not_admin_key',
    })
  })

  it.each([
    'not-a-key',
    'sk-admin-short',
    'sk-admin-broken key with some spaces',
    `sk-ant-admin01-${'A'.repeat(40)}`,
  ])('%s は invalid_format', (key) => {
    expect(normalizeOpenAIAdminApiKeyDetailed(key)).toEqual({ ok: false, error: 'invalid_format' })
  })

  it('上限を超える長さは too_long', () => {
    expect(normalizeOpenAIAdminApiKeyDetailed(`sk-admin-${'A'.repeat(OPENAI_ADMIN_API_KEY_MAX_LENGTH)}`)).toEqual({
      ok: false,
      error: 'too_long',
    })
  })
})

describe('openaiPartialKeyHint', () => {
  it('プレフィックスと末尾 4 文字だけを見せる', () => {
    expect(openaiPartialKeyHint(` ${VALID_KEY}\n`)).toBe('sk-admin-...wxyz')
  })

  it('形式が不正な値は null', () => {
    expect(openaiPartialKeyHint('not-a-key')).toBeNull()
  })
})

describe('openaiRedactedValueToHint', () => {
  it('伏せ字の表記を ... に揃える', () => {
    expect(openaiRedactedValueToHint('sk-abc...def')).toBe('sk-abc...def')
    expect(openaiRedactedValueToHint(`sk-proj-${'*'.repeat(120)}wxyz`)).toBe('sk-proj-...wxyz')
    expect(openaiRedactedValueToHint('sk-proj-…wxyz')).toBe('sk-proj-...wxyz')
  })

  it('伏せ字のない値は、キーそのものかもしれないため null にする', () => {
    expect(openaiRedactedValueToHint(`sk-proj-${'A'.repeat(40)}`)).toBeNull()
  })

  it('空・未設定は null、長い値は DB の上限に収める', () => {
    expect(openaiRedactedValueToHint(null)).toBeNull()
    expect(openaiRedactedValueToHint(' ')).toBeNull()
    expect(openaiRedactedValueToHint(`sk-...${'x'.repeat(200)}`)).toHaveLength(50)
  })
})

describe('openaiKeyHintsMatch', () => {
  it('見せる文字数が違っても、同じキーを指し得るなら一致とみなす', () => {
    expect(openaiKeyHintsMatch('sk-admin-...wxyz', 'sk-admin...xyz')).toBe(true)
    expect(openaiKeyHintsMatch('sk-admin-...wxyz', 'sk-admin-AbC...wxyz')).toBe(true)
  })

  it('先頭か末尾が矛盾するなら一致しない', () => {
    expect(openaiKeyHintsMatch('sk-admin-...wxyz', 'sk-admin-...abcd')).toBe(false)
    expect(openaiKeyHintsMatch('sk-admin-...wxyz', 'sk-proj-...wxyz')).toBe(false)
  })

  it('末尾が短すぎる・伏せ字のない値は、完全一致のときだけ一致とみなす', () => {
    expect(openaiKeyHintsMatch('sk-admin-...', 'sk-admin-...wxyz')).toBe(false)
    expect(openaiKeyHintsMatch('sk-admin-...yz', 'sk-admin-...wxyz')).toBe(false)
    expect(openaiKeyHintsMatch('wxyz', 'sk-admin-...wxyz')).toBe(false)
    expect(openaiKeyHintsMatch('wxyz', 'wxyz')).toBe(true)
  })
})
