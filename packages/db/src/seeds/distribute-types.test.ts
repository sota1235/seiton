import { describe, it, expect } from 'vitest'
import { computeMissingPresetTypes } from './distribute-types'

describe('computeMissingPresetTypes', () => {
  const presetTypes = [
    { id: 'ktp-1', name: 'Bot Token' },
    { id: 'ktp-2', name: 'User Token' },
    { id: 'ktp-3', name: 'App-Level Token' },
  ]

  it('未配布のタイプのみを返す', () => {
    const existing = [
      { presetId: 'ktp-1', name: 'Bot Token' },
      { presetId: 'ktp-2', name: 'User Token' },
    ]
    expect(computeMissingPresetTypes(presetTypes, existing)).toEqual([
      { id: 'ktp-3', name: 'App-Level Token' },
    ])
  })

  it('全タイプ配布済みなら空配列を返す', () => {
    const existing = presetTypes.map((tp) => ({ presetId: tp.id, name: tp.name }))
    expect(computeMissingPresetTypes(presetTypes, existing)).toEqual([])
  })

  it('組織側が空なら全タイプを返す（有効化直後の欠落補充）', () => {
    expect(computeMissingPresetTypes(presetTypes, [])).toEqual(presetTypes)
  })

  it('同名のカスタムタイプ（presetId=NULL）がある場合は unique 違反を避けるため配布しない', () => {
    const existing = [
      { presetId: 'ktp-1', name: 'Bot Token' },
      { presetId: null, name: 'App-Level Token' },
    ]
    expect(computeMissingPresetTypes(presetTypes, existing)).toEqual([
      { id: 'ktp-2', name: 'User Token' },
    ])
  })

  it('カスタムタイプの presetId=NULL を配布済み判定に含めない', () => {
    const existing = [{ presetId: null, name: 'Custom Type' }]
    expect(computeMissingPresetTypes(presetTypes, existing)).toEqual(presetTypes)
  })
})
