import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  /** ロックを取る 2 つの SELECT（組織の管理者 → 対象のユーザー）の結果を、実行順に返す */
  lockedSelect: vi.fn(),
  updateSet: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../index', () => ({
  db: {
    transaction: mocks.transaction,
  },
}))

vi.mock('../schema/users', () => ({ users: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

import { updateUserRole, UserServiceError } from './user-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseParams = {
  organizationId: 'org-1',
  actor: { actorType: 'user' as const, actorId: 'user-1' },
}

describe('updateUserRole', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'user-2', role: 'admin' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })

    mocks.lockedSelect.mockReset()
    const lockable = { for: mocks.lockedSelect }
    const txSelect = () => ({
      from: () => ({ where: () => ({ ...lockable, orderBy: () => lockable }) }),
    })
    const txUpdate = vi.fn().mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      return fn({ select: txSelect, update: txUpdate })
    })
  })

  it('ユーザーのロールを更新して audit log を記録する', async () => {
    mocks.lockedSelect.mockResolvedValueOnce([{ id: 'user-1' }]).mockResolvedValueOnce([{ role: 'member' }])

    const result = await updateUserRole({
      ...baseParams,
      targetUserId: 'user-2',
      newRole: 'admin',
    })

    expect(result).toEqual({ id: 'user-2', role: 'admin' })
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
        action: AUDIT_ACTIONS.USER_ROLE_UPDATE,
        resourceType: RESOURCE_TYPES.USER,
        resourceId: 'user-2',
        before: { role: 'member' },
        after: { role: 'admin' },
      }),
      expect.anything(),
    )
  })

  it('自分自身のロール変更は SELF_ROLE_CHANGE エラーを投げる', async () => {
    await expect(updateUserRole({
      ...baseParams,
      targetUserId: 'user-1',
      newRole: 'member',
    })).rejects.toThrow(UserServiceError)

    await expect(updateUserRole({
      ...baseParams,
      targetUserId: 'user-1',
      newRole: 'member',
    })).rejects.toMatchObject({ code: 'SELF_ROLE_CHANGE' })
  })

  it('最後の admin を降格しようとすると LAST_ADMIN エラーを投げる', async () => {
    mocks.lockedSelect.mockResolvedValueOnce([{ id: 'user-2' }]).mockResolvedValueOnce([{ role: 'admin' }])

    await expect(updateUserRole({
      ...baseParams,
      targetUserId: 'user-2',
      newRole: 'member',
    })).rejects.toMatchObject({ code: 'LAST_ADMIN' })
    expect(mocks.updateSet).not.toHaveBeenCalled()
  })

  it('admin が複数いる場合は降格できる', async () => {
    mocks.lockedSelect
      .mockResolvedValueOnce([{ id: 'user-1' }, { id: 'user-2' }])
      .mockResolvedValueOnce([{ role: 'admin' }])

    const result = await updateUserRole({
      ...baseParams,
      targetUserId: 'user-2',
      newRole: 'member',
    })

    expect(result).toEqual({ id: 'user-2', role: 'admin' })
  })

  it('ユーザーが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.lockedSelect.mockResolvedValueOnce([{ id: 'user-1' }]).mockResolvedValueOnce([])

    await expect(updateUserRole({
      ...baseParams,
      targetUserId: 'user-999',
      newRole: 'admin',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
