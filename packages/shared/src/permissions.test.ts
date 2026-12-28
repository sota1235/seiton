import { describe, it, expect } from 'vitest'
import {
  PERMISSION_DETAILS_MAX_DEPTH,
  PERMISSION_DETAILS_MAX_LENGTH,
  exceedsJsonDepth,
  isPermissionDetailsWithinLimits,
  toManualPermissions,
} from './permissions'

/** depth 段の入れ子。オブジェクトと配列を交互に重ねる */
function nested(depth: number): unknown {
  let value: unknown = 'leaf'
  for (let i = 0; i < depth; i++) value = i % 2 === 0 ? { child: value } : [value]
  return value
}

describe('toManualPermissions', () => {
  it('入力値を { source: manual, freeText } に変換する', () => {
    expect(toManualPermissions('repo, write:packages')).toEqual({
      source: 'manual',
      freeText: 'repo, write:packages',
    })
  })

  it('前後の空白を除去する', () => {
    expect(toManualPermissions('  repo  ')).toEqual({
      source: 'manual',
      freeText: 'repo',
    })
  })

  it('空文字は undefined を返す', () => {
    expect(toManualPermissions('')).toBeUndefined()
  })

  it('空白のみは undefined を返す', () => {
    expect(toManualPermissions('   ')).toBeUndefined()
  })

  it('null / undefined は undefined を返す', () => {
    expect(toManualPermissions(null)).toBeUndefined()
    expect(toManualPermissions(undefined)).toBeUndefined()
  })

  it('改行を含む複数行の入力もそのまま保持する', () => {
    const input = 'リポジトリの読み取り権限のみ。\nデプロイには使用しないこと。'

    expect(toManualPermissions(input)).toEqual({ source: 'manual', freeText: input })
  })
})

describe('exceedsJsonDepth', () => {
  it.each([
    ['文字列は 0 段', 'text', 0, false],
    ['空のオブジェクトは 1 段', {}, 0, true],
    ['空のオブジェクトは 1 段', {}, 1, false],
    ['配列も 1 段と数える', { list: [{ name: 'a' }] }, 2, true],
    ['配列も 1 段と数える', { list: [{ name: 'a' }] }, 3, false],
    ['いちばん深い枝で決まる', { shallow: 1, deep: { deeper: { deepest: null } } }, 2, true],
  ])('%s（上限 %#）', (_label, value, maxDepth, expected) => {
    expect(exceedsJsonDepth(value, maxDepth)).toBe(expected)
  })

  it('深い入れ子でも、エラーにならずに判定する', () => {
    // 再帰で数えると、数千段でスタックがあふれる
    expect(exceedsJsonDepth(nested(100_000), 8)).toBe(true)
  })
})

describe('isPermissionDetailsWithinLimits', () => {
  it('上限ちょうどの深さまでは通し、1 段でも深ければ通さない', () => {
    expect(isPermissionDetailsWithinLimits(nested(PERMISSION_DETAILS_MAX_DEPTH))).toBe(true)
    expect(isPermissionDetailsWithinLimits(nested(PERMISSION_DETAILS_MAX_DEPTH + 1))).toBe(false)
  })

  it('JSON にした長さが上限ちょうどまでは通し、1 文字でも長ければ通さない', () => {
    // {"note":"..."} の記号と項目名の分（11 文字）を引く
    const details = (length: number) => ({ note: 'a'.repeat(length - 11) })
    expect(JSON.stringify(details(PERMISSION_DETAILS_MAX_LENGTH))).toHaveLength(PERMISSION_DETAILS_MAX_LENGTH)
    expect(isPermissionDetailsWithinLimits(details(PERMISSION_DETAILS_MAX_LENGTH))).toBe(true)
    expect(isPermissionDetailsWithinLimits(details(PERMISSION_DETAILS_MAX_LENGTH + 1))).toBe(false)
  })

  it('深い入れ子は、JSON にする前に断る', () => {
    // JSON.stringify は深い入れ子でスタックがあふれる
    expect(isPermissionDetailsWithinLimits(nested(100_000))).toBe(false)
  })
})
