import { describe, it, expect } from 'vitest'
import { cn, formatDate, isValidConfigUrl } from './utils'

describe('cn', () => {
  it('単一のクラス名をそのまま返す', () => {
    expect(cn('foo')).toBe('foo')
  })

  it('複数のクラス名を結合する', () => {
    expect(cn('foo', 'bar')).toBe('foo bar')
  })

  it('falsy な値を無視する', () => {
    expect(cn('foo', undefined, null, false, 'bar')).toBe('foo bar')
  })

  it('条件付きクラス名を正しく処理する', () => {
    expect(cn({ foo: true, bar: false, baz: true })).toBe('foo baz')
  })

  it('Tailwind の競合クラスを後勝ちでマージする', () => {
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4')
  })

  it('テキストカラーの競合を解決する', () => {
    expect(cn('text-red-500', 'text-blue-500')).toBe('text-blue-500')
  })
})

describe('isValidConfigUrl', () => {
  it('https の URL を許可する', () => {
    expect(isValidConfigUrl('https://github.com/my-org/my-repo/settings/secrets/actions')).toBe(true)
  })

  it('http の URL を拒否する', () => {
    expect(isValidConfigUrl('http://example.com')).toBe(false)
  })

  it('javascript スキームを拒否する', () => {
    expect(isValidConfigUrl('javascript:alert(1)')).toBe(false)
  })

  it('URL としてパースできない値を拒否する', () => {
    expect(isValidConfigUrl('not a url')).toBe(false)
    expect(isValidConfigUrl('')).toBe(false)
  })
})

describe('formatDate', () => {
  it('ISO 8601 文字列を ja-JP 形式にフォーマットする', () => {
    const result = formatDate('2025-03-15T10:30:00.000Z')
    expect(result).toBe('2025/03/15')
  })

  it('日付のみの文字列をフォーマットする', () => {
    const result = formatDate('2024-01-01')
    expect(result).toBe('2024/01/01')
  })

  it('時刻部分は出力に含めない', () => {
    const result = formatDate('2025-12-31T23:59:59.999Z')
    expect(result).toMatch(/^\d{4}\/\d{2}\/\d{2}$/)
  })
})
