import { describe, expect, it } from 'vitest'
import {
  CREDENTIALS_DB_POOL_MAX_DEFAULT,
  DATABASE_POOL_IDLE_TIMEOUT_SECONDS,
  DATABASE_POOL_MAX_DEFAULT,
  DATABASE_POOL_MAX_LIFETIME_SECONDS,
  buildPostgresPoolOptions,
  resolvePoolMax,
} from './database-pool'

describe('resolvePoolMax', () => {
  it('正の整数の環境変数値を使う', () => {
    expect(resolvePoolMax('8', 5)).toBe(8)
  })

  it.each([
    ['未設定', undefined],
    ['空文字', ''],
    ['空白のみ', '  '],
  ])('%s はフォールバックに落とす', (_label, input) => {
    expect(resolvePoolMax(input, 5)).toBe(5)
  })

  it.each([
    ['数値でない', 'ten'],
    ['小数', '2.5'],
    ['0', '0'],
    ['負数', '-3'],
  ])('不正値（%s）はフォールバックに落とす（無制限・接続不能を防ぐ）', (_label, input) => {
    expect(resolvePoolMax(input, 5)).toBe(5)
  })
})

describe('buildPostgresPoolOptions', () => {
  it('上限とアイドル・寿命の設定を組み立てる', () => {
    expect(buildPostgresPoolOptions(undefined, DATABASE_POOL_MAX_DEFAULT)).toEqual({
      max: DATABASE_POOL_MAX_DEFAULT,
      idle_timeout: DATABASE_POOL_IDLE_TIMEOUT_SECONDS,
      max_lifetime: DATABASE_POOL_MAX_LIFETIME_SECONDS,
    })
  })

  it('環境変数の上書きが max に反映される', () => {
    expect(buildPostgresPoolOptions('12', CREDENTIALS_DB_POOL_MAX_DEFAULT).max).toBe(12)
  })
})
