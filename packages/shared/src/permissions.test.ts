import { describe, it, expect } from 'vitest'
import { toManualPermissions } from './permissions'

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
