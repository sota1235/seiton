import { describe, expect, it } from 'vitest'
import type { SyncPreviewItem, SyncPreviewResult } from '@seiton/shared'
import { hasUnsynced, isUpToDate } from './preview-state'

const preview = (
  dispositions: SyncPreviewItem['disposition'][],
  disappeared: SyncPreviewResult['disappeared'] = [],
): SyncPreviewResult => ({
  items: dispositions.map((disposition, i) => ({
    externalId: `ws/${i}`,
    disposition,
    existingCredentialId: null,
    changedFields: [],
  })),
  disappeared,
})

describe('isUpToDate', () => {
  it('すべて変更なしなら最新', () => {
    expect(isUpToDate(preview(['unchanged', 'unchanged']))).toBe(true)
  })

  it.each(['create', 'update', 'possible_duplicate'] as const)('%s が 1 件でもあれば最新ではない', (disposition) => {
    expect(isUpToDate(preview(['unchanged', disposition]))).toBe(false)
  })

  it('なくなったキーがあれば、記録できるので最新ではない', () => {
    expect(isUpToDate(preview(['unchanged'], [{ externalId: 'ws/x', credentialId: 'c', displayName: 'x' }]))).toBe(false)
  })
})

describe('hasUnsynced', () => {
  it.each([
    ['create', true],
    ['possible_duplicate', true],
    ['update', false],
    ['unchanged', false],
  ] as const)('%s なら %s', (disposition, expected) => {
    expect(hasUnsynced(preview([disposition]))).toBe(expected)
  })
})
