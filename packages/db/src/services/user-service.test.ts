import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      users: { findFirst: mocks.findFirst },
    },
    update: mocks.update,
  },
}))

vi.mock('../schema/users', () => ({ users: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

import { updateUserRole, UserServiceError } from './user-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseParams = {
  organizationId: 'org-1',
  actorId: 'user-1',
}

describe('updateUserRole', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'user-2', role: 'admin' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('ユーザーのロールを更新して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'user-2', role: 'member', organizationId: 'org-1' })

    const result = await updateUserRole({
      ...baseParams,
      targetUserId: 'user-2',
      newRole: 'admin',
    })

    expect(result).toEqual({ id: 'user-2', role: 'admin' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
        action: AUDIT_ACTIONS.USER_ROLE_UPDATE,
        resourceType: RESOURCE_TYPES.USER,
        resourceId: 'user-2',
        before: { role: 'member' },
        after: { role: 'admin' },
      }),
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

  it('ユーザーが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(updateUserRole({
      ...baseParams,
      targetUserId: 'user-999',
      newRole: 'admin',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
