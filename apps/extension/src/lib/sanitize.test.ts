import { describe, it, expect } from 'vitest'
import { EXTENSION_SYNC_LIMITS } from '@seiton/shared'
import { sanitizeHint } from './sanitize'

describe('sanitizeHint', () => {
  it.each([
    // [入力, 期待値]
    ['secret_abcdefghijklmnop3kfa', '3kfa'],
    ['ntn_1234567890abcdwxyz', 'wxyz'],
    ['secret_…3kfa', '3kfa'],
    ['ntn_••••abcd', 'abcd'],
    ['****efgh', 'efgh'],
    ['ab', 'ab'],
    ['a', 'a'],
    ['  1234  ', '1234'],
    ['••••', null],
    ['', null],
    ['…・*-_ ', null],
  ])('%j → %j', (input, expected) => {
    expect(sanitizeHint(input)).toBe(expected)
  })

  it('全文シークレットを渡しても出力は末尾4文字に切り詰められる', () => {
    const fullSecret = `secret_${'A'.repeat(40)}Z9x8`
    expect(sanitizeHint(fullSecret)).toBe('Z9x8')
  })

  it('出力は常にサーバー側の identifierHint 上限以下になる', () => {
    const inputs = [
      'secret_' + 'a'.repeat(1000),
      'x'.repeat(10_000),
      Array.from({ length: 100 }, (_, i) => `part${i}`).join('•'),
    ]
    for (const input of inputs) {
      const result = sanitizeHint(input)
      expect(result).not.toBeNull()
      expect(result!.length).toBeLessThanOrEqual(EXTENSION_SYNC_LIMITS.IDENTIFIER_HINT)
    }
  })
})
