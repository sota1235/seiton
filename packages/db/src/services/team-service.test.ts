import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findFirstTeamMembers: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      teams: { findFirst: mocks.findFirst },
      teamMembers: { findFirst: mocks.findFirstTeamMembers },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: async (fn: (tx: unknown) => Promise<void>) => {
      const tx = {
        update: mocks.update,
        delete: mocks.deleteFn,
      }
      await fn(tx)
    },
  },
}))

vi.mock('../schema/teams', () => ({ teams: {} }))
vi.mock('../schema/team-members', () => ({ teamMembers: {} }))
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import {
  createTeam,
  updateTeam,
  deleteTeam,
  addTeamMember,
  removeTeamMember,
  TeamServiceError,
} from './team-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseActorParams = {
  organizationId: 'org-1',
  actorType: 'user' as const,
  actorId: 'user-1',
}

describe('createTeam', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', name: 'Dev Team', organizationId: 'org-1' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('チームを作成して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const result = await createTeam({
      ...baseActorParams,
      name: 'Dev Team',
      description: 'Development team',
    })

    expect(result).toEqual({ id: 'generated-id', name: 'Dev Team', organizationId: 'org-1' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.TEAM_CREATE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: 'generated-id',
      }),
    )
  })

  it('同じ名前のチームが存在する場合 DUPLICATE_NAME エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'existing-team', name: 'Dev Team' })

    await expect(createTeam({
      ...baseActorParams,
      name: 'Dev Team',
    })).rejects.toThrow(TeamServiceError)

    await expect(createTeam({
      ...baseActorParams,
      name: 'Dev Team',
    })).rejects.toMatchObject({ code: 'DUPLICATE_NAME' })
  })
})

describe('updateTeam', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'team-1', name: 'Updated Team' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('チームを更新して audit log を記録する', async () => {
    // First call: find existing team; Second call: check duplicate name
    mocks.findFirst
      .mockResolvedValueOnce({ id: 'team-1', name: 'Old Name', description: null, organizationId: 'org-1' })
      .mockResolvedValueOnce(undefined)

    const result = await updateTeam({
      ...baseActorParams,
      teamId: 'team-1',
      updates: { name: 'Updated Team' },
    })

    expect(result).toEqual({ id: 'team-1', name: 'Updated Team' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.TEAM_UPDATE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: 'team-1',
      }),
    )
  })

  it('チームが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(updateTeam({
      ...baseActorParams,
      teamId: 'team-999',
      updates: { name: 'New Name' },
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('重複する名前に更新しようとすると DUPLICATE_NAME エラーを投げる', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ id: 'team-1', name: 'Old Name', organizationId: 'org-1' })
      .mockResolvedValueOnce({ id: 'team-2', name: 'Taken Name' })

    await expect(updateTeam({
      ...baseActorParams,
      teamId: 'team-1',
      updates: { name: 'Taken Name' },
    })).rejects.toMatchObject({ code: 'DUPLICATE_NAME' })
  })
})

describe('deleteTeam', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const updateWhereMock = vi.fn().mockResolvedValue([])
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.deleteWhere.mockResolvedValue([])
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('チームを削除して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', name: 'Dev Team', organizationId: 'org-1' })

    await deleteTeam({
      ...baseActorParams,
      teamId: 'team-1',
    })

    // update credentials, delete members, delete team
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(2)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.TEAM_DELETE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: 'team-1',
        before: { name: 'Dev Team' },
      }),
    )
  })

  it('チームが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(deleteTeam({
      ...baseActorParams,
      teamId: 'team-999',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('addTeamMember', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', teamId: 'team-1', userId: 'user-2' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('メンバーを追加して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', name: 'Dev Team', organizationId: 'org-1' })
    mocks.findFirstTeamMembers.mockResolvedValue(undefined)

    const result = await addTeamMember({
      ...baseActorParams,
      teamId: 'team-1',
      userId: 'user-2',
    })

    expect(result).toEqual({ id: 'generated-id', teamId: 'team-1', userId: 'user-2' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.TEAM_MEMBER_ADD,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: 'team-1',
        after: { userId: 'user-2' },
      }),
    )
  })

  it('チームが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(addTeamMember({
      ...baseActorParams,
      teamId: 'team-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('既にメンバーの場合 ALREADY_MEMBER エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', name: 'Dev Team', organizationId: 'org-1' })
    mocks.findFirstTeamMembers.mockResolvedValue({ id: 'member-1', teamId: 'team-1', userId: 'user-2' })

    await expect(addTeamMember({
      ...baseActorParams,
      teamId: 'team-1',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'ALREADY_MEMBER' })
  })
})

describe('removeTeamMember', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue([])
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('メンバーを削除して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', name: 'Dev Team', organizationId: 'org-1' })
    mocks.findFirstTeamMembers.mockResolvedValue({ id: 'member-1', teamId: 'team-1', userId: 'user-2' })

    await removeTeamMember({
      ...baseActorParams,
      teamId: 'team-1',
      userId: 'user-2',
    })

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.TEAM_MEMBER_REMOVE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: 'team-1',
        before: { userId: 'user-2' },
      }),
    )
  })

  it('チームが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(removeTeamMember({
      ...baseActorParams,
      teamId: 'team-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('メンバーが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', name: 'Dev Team', organizationId: 'org-1' })
    mocks.findFirstTeamMembers.mockResolvedValue(undefined)

    await expect(removeTeamMember({
      ...baseActorParams,
      teamId: 'team-1',
      userId: 'user-999',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
