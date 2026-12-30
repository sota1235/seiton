import { describe, expect, it } from 'vitest'
import { isOlderVersion } from './version'

describe('isOlderVersion', () => {
  it.each([
    ['0.0.6', '0.0.7', true],
    ['0.0.9', '0.0.10', true],
    ['0.9.9', '1.0.0', true],
    ['1.0', '1.0.1', true],
    ['0.0.7', '0.0.7', false],
    ['1.0', '1.0.0', false],
    // 複数の環境を使い分けていて、接続先の方が古い場合
    ['0.1.0', '0.0.9', false],
    ['0.0.7', 'unknown', false],
  ])('%s に対して %s が配られていれば %s', (current, latest, expected) => {
    expect(isOlderVersion(current, latest)).toBe(expected)
  })
})
