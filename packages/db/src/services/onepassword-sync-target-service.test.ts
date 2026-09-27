import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const integrationsFindFirst = vi.fn()
  const targetsFindMany = vi.fn()
  const txTargetsFindMany = vi.fn()
  const txTargetsFindFirst = vi.fn()
  const txCount = vi.fn().mockResolvedValue(0)
  const txUpdateWhere = vi.fn().mockResolvedValue(undefined)
  const txUpdateSet = vi.fn(() => ({ where: txUpdateWhere }))
  const txUpdate = vi.fn(() => ({ set: txUpdateSet }))
  const txDeleteWhere = vi.fn().mockResolvedValue(undefined)
  const txDelete = vi.fn(() => ({ where: txDeleteWhere }))
  const createAuditLog = vi.fn().mockResolvedValue(undefined)

  const tx = {
    query: {
      onepasswordSyncTargets: { findMany: txTargetsFindMany, findFirst: txTargetsFindFirst },
    },
    $count: txCount,
    update: txUpdate,
    delete: txDelete,
  }

  return {
    integrationsFindFirst,
    targetsFindMany,
    txCount,
    txTargetsFindMany,
    txTargetsFindFirst,
    txUpdate,
    txUpdateSet,
    txUpdateWhere,
    txDelete,
    txDeleteWhere,
    createAuditLog,
    tx,
  }
})

vi.mock('../index', () => ({
  db: {
    query: {
      integrations: { findFirst: mocks.integrationsFindFirst },
      onepasswordSyncTargets: { findMany: mocks.targetsFindMany },
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mocks.tx),
  },
}))
vi.mock('../schema/integrations', () => ({
  integrations: { id: 'id', organizationId: 'organizationId' },
}))
vi.mock('../schema/onepassword-sync-targets', () => ({
  onepasswordSyncTargets: {
    id: 'id',
    organizationId: 'organizationId',
    integrationId: 'integrationId',
    status: 'status',
  },
}))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

import {
  ONEPASSWORD_SYNC_TARGET_MAX_APPROVED,
  OnePasswordSyncTargetError,
  deleteOnePasswordSyncTarget,
  listOnePasswordSyncTargets,
  onepasswordSyncTargetChangesAffectLocations,
  updateOnePasswordSyncTargetStatuses,
} from './onepassword-sync-target-service'
import { AUDIT_ACTIONS } from '../audit-log-constants'

const baseParams = {
  integrationId: 'int-1',
  organizationId: 'org-1',
  actor: { actorType: 'user' as const, actorId: 'user-1' },
}

function targetRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'target-1',
    organizationId: 'org-1',
    integrationId: 'int-1',
    vaultId: 'vault-1',
    itemId: 'item-1',
    vaultName: 'Infra',
    itemTitle: 'Stripe API Key',
    status: 'pending',
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.integrationsFindFirst.mockResolvedValue({ id: 'int-1', type: 'onepassword' })
  mocks.txTargetsFindMany.mockResolvedValue([])
})

describe('listOnePasswordSyncTargets', () => {
  it('1Password 以外のインテグレーションは NOT_FOUND', async () => {
    mocks.integrationsFindFirst.mockResolvedValue({ id: 'int-1', type: 'github' })
    await expect(
      listOnePasswordSyncTargets({ integrationId: 'int-1', organizationId: 'org-1' }),
    ).rejects.toMatchObject({ name: 'OnePasswordSyncTargetError', code: 'NOT_FOUND' })
  })

  it('組織・インテグレーションでスコープした一覧を返す', async () => {
    const rows = [targetRow()]
    mocks.targetsFindMany.mockResolvedValue(rows)
    await expect(
      listOnePasswordSyncTargets({ integrationId: 'int-1', organizationId: 'org-1' }),
    ).resolves.toBe(rows)
  })
})

describe('updateOnePasswordSyncTargetStatuses', () => {
  it('pending → approved を適用し、承認者と監査ログを記録する', async () => {
    mocks.txTargetsFindMany.mockResolvedValueOnce([targetRow()])
    const result = await updateOnePasswordSyncTargetStatuses({
      ...baseParams,
      updates: [{ id: 'target-1', status: 'approved' }],
    })

    expect(result).toEqual([{ id: 'target-1', status: 'approved', previousStatus: 'pending' }])
    expect(mocks.txUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'approved', approvedByUserId: 'user-1' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_APPROVE,
        resourceId: 'int-1',
        after: expect.objectContaining({ count: 1 }),
      }),
      mocks.tx,
    )
  })

  it('dismissed → pending は RESTORE として記録する', async () => {
    mocks.txTargetsFindMany.mockResolvedValueOnce([targetRow({ status: 'dismissed' })])
    await updateOnePasswordSyncTargetStatuses({
      ...baseParams,
      updates: [{ id: 'target-1', status: 'pending' }],
    })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_RESTORE }),
      mocks.tx,
    )
  })

  it('許可されない遷移（dismissed → approved）は INVALID_TRANSITION で全体を失敗させる', async () => {
    mocks.txTargetsFindMany.mockResolvedValueOnce([
      targetRow(),
      targetRow({ id: 'target-2', status: 'dismissed' }),
    ])
    await expect(
      updateOnePasswordSyncTargetStatuses({
        ...baseParams,
        updates: [
          { id: 'target-1', status: 'approved' },
          { id: 'target-2', status: 'approved' },
        ],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_TRANSITION' })
    expect(mocks.txUpdate).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('存在しない行は NOT_FOUND', async () => {
    mocks.txTargetsFindMany.mockResolvedValueOnce([])
    await expect(
      updateOnePasswordSyncTargetStatuses({
        ...baseParams,
        updates: [{ id: 'missing', status: 'approved' }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('同じ状態への変更は冪等（更新も監査ログも行わない）', async () => {
    mocks.txTargetsFindMany.mockResolvedValueOnce([targetRow({ status: 'approved' })])
    const result = await updateOnePasswordSyncTargetStatuses({
      ...baseParams,
      updates: [{ id: 'target-1', status: 'approved' }],
    })
    expect(result).toEqual([])
    expect(mocks.txUpdate).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('重複 id は最後に指定された状態だけを採用する（二重計上・矛盾ログを防ぐ）', async () => {
    mocks.txTargetsFindMany.mockResolvedValueOnce([targetRow()])
    const result = await updateOnePasswordSyncTargetStatuses({
      ...baseParams,
      updates: [
        { id: 'target-1', status: 'approved' },
        { id: 'target-1', status: 'dismissed' },
      ],
    })

    expect(result).toEqual([{ id: 'target-1', status: 'dismissed', previousStatus: 'pending' }])
    expect(mocks.txUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_DISMISS }),
      mocks.tx,
    )
  })

  it('承認済み上限を超える承認は APPROVED_LIMIT_EXCEEDED', async () => {
    mocks.txTargetsFindMany.mockResolvedValueOnce([targetRow()])
    mocks.txCount.mockResolvedValueOnce(ONEPASSWORD_SYNC_TARGET_MAX_APPROVED)
    await expect(
      updateOnePasswordSyncTargetStatuses({
        ...baseParams,
        updates: [{ id: 'target-1', status: 'approved' }],
      }),
    ).rejects.toMatchObject({ code: 'APPROVED_LIMIT_EXCEEDED' })
  })
})

describe('onepasswordSyncTargetChangesAffectLocations', () => {
  it('承認と承認済みからの同期解除は Location に影響する', () => {
    expect(
      onepasswordSyncTargetChangesAffectLocations([
        { status: 'approved', previousStatus: 'pending' },
      ]),
    ).toBe(true)
    expect(
      onepasswordSyncTargetChangesAffectLocations([
        { status: 'dismissed', previousStatus: 'approved' },
      ]),
    ).toBe(true)
  })

  it('候補の却下・再検討は Location に影響しない', () => {
    expect(
      onepasswordSyncTargetChangesAffectLocations([
        { status: 'dismissed', previousStatus: 'pending' },
        { status: 'pending', previousStatus: 'dismissed' },
      ]),
    ).toBe(false)
    expect(onepasswordSyncTargetChangesAffectLocations([])).toBe(false)
  })
})

describe('deleteOnePasswordSyncTarget', () => {
  it('pending の行を削除し監査ログを記録する', async () => {
    mocks.txTargetsFindFirst.mockResolvedValue(targetRow())
    await deleteOnePasswordSyncTarget({ ...baseParams, targetId: 'target-1' })
    expect(mocks.txDelete).toHaveBeenCalled()
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_DELETE }),
      mocks.tx,
    )
  })

  it('approved の行は APPROVED_NOT_DELETABLE で削除できない', async () => {
    mocks.txTargetsFindFirst.mockResolvedValue(targetRow({ status: 'approved' }))
    await expect(
      deleteOnePasswordSyncTarget({ ...baseParams, targetId: 'target-1' }),
    ).rejects.toBeInstanceOf(OnePasswordSyncTargetError)
    expect(mocks.txDelete).not.toHaveBeenCalled()
  })
})
