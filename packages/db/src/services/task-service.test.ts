import { describe, it, expect, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'

vi.mock('../index', () => {
  // サブクエリ構築用の最小チェーン（実行はされない）
  const subquery = { where: vi.fn().mockReturnValue({}) }
  const from = vi.fn().mockReturnValue(subquery)
  return { db: { select: vi.fn().mockReturnValue({ from }) } }
})

const { mergeByCredentialId, queryCredentialTaskRows, toRotationDueTask, toNoteUnattachedTask, toRevokePendingTask } = await import('./task-service')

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

describe('toRotationDueTask', () => {
  it('taskType を付与して行をマッピングする', () => {
    const createdAt = new Date('2026-01-01T00:00:00Z')
    const lastRotatedAt = new Date('2026-05-01T00:00:00Z')

    expect(toRotationDueTask({
      credentialId: 'cred-1',
      credentialName: null,
      serviceName: 'Stripe',
      keyTypeName: 'API Key',
      lastRotatedAt,
      rotationPeriodDays: 90,
      createdAt,
    })).toEqual({
      taskType: 'rotation_due',
      credentialId: 'cred-1',
      credentialName: null,
      serviceName: 'Stripe',
      keyTypeName: 'API Key',
      lastRotatedAt,
      rotationPeriodDays: 90,
      createdAt,
    })
  })
})

describe('toNoteUnattachedTask', () => {
  it('taskType を付与して行をマッピングする（identifierHint null 許容）', () => {
    const createdAt = new Date('2026-02-01T00:00:00Z')

    expect(toNoteUnattachedTask({
      credentialId: 'cred-2',
      credentialName: null,
      serviceName: 'AWS',
      keyTypeName: 'IAM Access Key',
      identifierHint: null,
      createdAt,
    })).toEqual({
      taskType: 'note_unattached',
      credentialId: 'cred-2',
      credentialName: null,
      serviceName: 'AWS',
      keyTypeName: 'IAM Access Key',
      identifierHint: null,
      createdAt,
    })
  })
})


describe('toRevokePendingTask', () => {
  const row = {
    credentialId: 'cred-1',
    credentialName: null,
    serviceName: 'Claude',
    keyTypeName: 'API Key',
    identifierHint: 'igAA',
    createdAt: new Date('2026-03-01T00:00:00Z'),
  }

  it('revoke_pending の形に変換する', () => {
    expect(toRevokePendingTask(row)).toEqual({
      taskType: 'revoke_pending',
      credentialId: 'cred-1',
      credentialName: null,
      serviceName: 'Claude',
      keyTypeName: 'API Key',
      identifierHint: 'igAA',
      createdAt: new Date('2026-03-01T00:00:00Z'),
    })
  })
})
