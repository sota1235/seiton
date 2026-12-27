import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      users: { findFirst: mocks.findFirst, findMany: mocks.findMany },
    },
    update: mocks.update,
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
    mocks.update.mockReturnValue({ set: mocks.updateSet })

    const txUpdate = vi.fn().mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      return fn({ update: txUpdate })
    })
  })

  it('ユーザーのロールを更新して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'user-2', role: 'member', organizationId: 'org-1' })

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
    mocks.findFirst.mockResolvedValue({ id: 'user-2', role: 'admin', organizationId: 'org-1' })
    mocks.findMany.mockResolvedValue([{ id: 'user-2' }])

    await expect(updateUserRole({
      ...baseParams,
      targetUserId: 'user-2',
      newRole: 'member',
    })).rejects.toMatchObject({ code: 'LAST_ADMIN' })
  })

  it('admin が複数いる場合は降格できる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'user-2', role: 'admin', organizationId: 'org-1' })
    mocks.findMany.mockResolvedValue([{ id: 'user-1' }, { id: 'user-2' }])

    const result = await updateUserRole({
      ...baseParams,
      targetUserId: 'user-2',
      newRole: 'member',
    })

    expect(result).toEqual({ id: 'user-2', role: 'admin' })
  })

  it('ユーザーが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(updateUserRole({
      ...baseParams,
      targetUserId: 'user-999',
      newRole: 'admin',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
