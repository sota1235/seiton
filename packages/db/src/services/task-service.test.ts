import { describe, it, expect, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'

vi.mock('../index', () => {
  // サブクエリ構築用の最小チェーン（実行はされない）
  const subquery = { where: vi.fn().mockReturnValue({}) }
  const from = vi.fn().mockReturnValue(subquery)
  return { db: { select: vi.fn().mockReturnValue({ from }) } }
})

const { mergeByCredentialId, queryCredentialTaskRows } = await import('./task-service')

describe('mergeByCredentialId', () => {
  it('credentialId で重複排除し、最初の出現を優先する', () => {
    const merged = mergeByCredentialId([
      [{ credentialId: 'a', source: 'admin' }, { credentialId: 'b', source: 'admin' }],
      [{ credentialId: 'b', source: 'team' }, { credentialId: 'c', source: 'team' }],
    ])

    expect(merged).toEqual([
      { credentialId: 'a', source: 'admin' },
      { credentialId: 'b', source: 'admin' },
      { credentialId: 'c', source: 'team' },
    ])
  })

  it('空のグループを渡すと空配列を返す', () => {
    expect(mergeByCredentialId([[], []])).toEqual([])
  })
})

describe('queryCredentialTaskRows', () => {
  const baseConditions = ['base-condition'] as unknown as SQL[]

  it('userId なしの場合は base 条件のみで 1 回だけクエリする', async () => {
    const buildQuery = vi.fn().mockResolvedValue([{ credentialId: 'a' }])

    const rows = await queryCredentialTaskRows(buildQuery, baseConditions, undefined)

    expect(buildQuery).toHaveBeenCalledTimes(1)
    expect(buildQuery).toHaveBeenCalledWith(baseConditions)
    expect(rows).toEqual([{ credentialId: 'a' }])
  })

  it('userId ありの場合は管理者・チームの 2 クエリを実行し重複排除して結合する', async () => {
    const buildQuery = vi.fn()
      .mockResolvedValueOnce([{ credentialId: 'a' }, { credentialId: 'b' }])
      .mockResolvedValueOnce([{ credentialId: 'b' }, { credentialId: 'c' }])

    const rows = await queryCredentialTaskRows(buildQuery, baseConditions, 'user-1')

    expect(buildQuery).toHaveBeenCalledTimes(2)
    // 両クエリとも base 条件に絞り込み条件を 1 つ足した形で呼ばれる
    for (const call of buildQuery.mock.calls) {
      const conditions = call[0] as SQL[]
      expect(conditions).toHaveLength(baseConditions.length + 1)
      expect(conditions[0]).toBe(baseConditions[0])
    }
    expect(rows.map((r) => r.credentialId)).toEqual(['a', 'b', 'c'])
  })
})

