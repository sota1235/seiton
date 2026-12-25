import { describe, it, expect, vi } from 'vitest'
import { DEFAULT_DRAIN_MAX_SECONDS, resolveDrainMaxSeconds } from './worker-config'

describe('resolveDrainMaxSeconds', () => {
  it('未設定・空文字は警告なしで既定値を使う', () => {
    const warn = vi.fn()

    expect(resolveDrainMaxSeconds(undefined, warn)).toBe(DEFAULT_DRAIN_MAX_SECONDS)
    expect(resolveDrainMaxSeconds('', warn)).toBe(DEFAULT_DRAIN_MAX_SECONDS)
    expect(resolveDrainMaxSeconds('  ', warn)).toBe(DEFAULT_DRAIN_MAX_SECONDS)
    expect(warn).not.toHaveBeenCalled()
  })

  it('正の数値はそのまま使う', () => {
    const warn = vi.fn()

    expect(resolveDrainMaxSeconds('120', warn)).toBe(120)
    expect(resolveDrainMaxSeconds('0.5', warn)).toBe(0.5)
    expect(warn).not.toHaveBeenCalled()
  })

  it.each(['abc', '300s', 'NaN', 'Infinity', '0', '-5'])(
    '不正な値 %s は警告して既定値に戻す（NaN は上限なし、0 以下は何も処理しない、になるため）',
    (raw) => {
      const warn = vi.fn()

      expect(resolveDrainMaxSeconds(raw, warn)).toBe(DEFAULT_DRAIN_MAX_SECONDS)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toContain('SCANNER_DRAIN_MAX_SECONDS')
    },
  )
})
