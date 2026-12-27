import { describe, it, expect, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'

vi.mock('@seiton/db', () => {
  // サブクエリ構築用の最小チェーン（実行はされない）
  const subquery = { where: vi.fn().mockReturnValue({}) }
  const from = vi.fn().mockReturnValue(subquery)
  return {
    db: { select: vi.fn().mockReturnValue({ from }) },
    identityLocations: { id: 'il.id', organizationId: 'il.org_id', archivedAt: 'il.archived_at', identifier: 'il.identifier', serviceId: 'il.service_id', typeId: 'il.type_id', path: 'il.path', firstDetectedAt: 'il.first_detected_at' },
    identityCredentials: { id: 'ic.id', organizationId: 'ic.org_id', status: 'ic.status', rotationPeriodDays: 'ic.rotation_period_days', serviceId: 'ic.service_id', keyTypeId: 'ic.key_type_id', lastRotatedAt: 'ic.last_rotated_at', createdAt: 'ic.created_at', ownerTeamId: 'ic.owner_team_id', identifierHint: 'ic.identifier_hint', issuerExpiresAt: 'ic.issuer_expires_at', plannedAction: 'ic.planned_action' },
    nhiLinks: { id: 'nl.id', locationId: 'nl.location_id' },
    locationAdmins: { locationId: 'la.location_id', userId: 'la.user_id' },
    credentialAdmins: { credentialId: 'ca.credential_id', userId: 'ca.user_id' },
    teamMembers: { teamId: 'tm.team_id', userId: 'tm.user_id' },
    services: { id: 's.id', name: 's.name' },
    credentialKeyTypes: { id: 'ckt.id', name: 'ckt.name' },
    locationTypes: { id: 'lt.id', name: 'lt.name' },
    noteCredentials: { noteId: 'nc.note_id', credentialId: 'nc.credential_id' },
    notes: { id: 'n.id', organizationId: 'n.org_id', status: 'n.status' },
  }
})

const { mergeByCredentialId, queryCredentialTaskRows, toRotationDueTask, toNoteUnattachedTask, toRevokePendingTask } = await import('./task-queries')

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
