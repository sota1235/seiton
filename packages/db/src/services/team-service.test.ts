import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  findFirstTeamMembers: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
  transactionStarted: vi.fn(),
  tx: {} as Record<string, unknown>,
  userBelongsToOrg: vi.fn().mockResolvedValue(true),
}))

// db.transaction のコールバックに渡す tx。db 本体と同じモック関数を指すので、
// 「insert が呼ばれた」といった既存の検証はそのまま通る。
mocks.tx['insert'] = mocks.insert
mocks.tx['update'] = mocks.update
mocks.tx['delete'] = mocks.deleteFn
mocks.tx['select'] = () => ({ from: () => ({ where: () => ({ for: async () => [] }) }) })

vi.mock('../index', () => ({
  db: {
    query: {
      teams: { findFirst: mocks.findFirst, findMany: mocks.findMany },
      teamMembers: { findFirst: mocks.findFirstTeamMembers },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      mocks.transactionStarted()
      return fn(mocks.tx)
    },
  },
}))

vi.mock('../schema/teams', () => ({ teams: {} }))
vi.mock('../schema/team-members', () => ({ teamMembers: {} }))
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../schema/notes', () => ({ notes: { ownerTeamId: 'notes.ownerTeamId' } }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))
vi.mock('./tenant-validation', () => ({ userBelongsToOrg: mocks.userBelongsToOrg }))

import {
  createTeam,
  updateTeam,
  deleteTeam,
  addTeamMember,
  removeTeamMember,
  syncTeamsFromGitHub,
  TeamServiceError,
} from './team-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseActorParams = {
  organizationId: 'org-1',
  actor: { actorType: 'user' as const, actorId: 'user-1' },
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
      mocks.tx,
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
      mocks.tx,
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

    // update credentials + locations + notes（FK 解除）, delete members, delete channels, delete team
    expect(mocks.update).toHaveBeenCalledTimes(3)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(3)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.TEAM_DELETE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: 'team-1',
        before: { name: 'Dev Team' },
      }),
      mocks.tx,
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
      mocks.tx,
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
      mocks.tx,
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

describe('syncTeamsFromGitHub', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    let idCounter = 0
    mocks.createId.mockImplementation(() => `generated-id-${++idCounter}`)
    const returningMock = vi.fn().mockResolvedValue([{}])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('mode=all で既存チームをスキップし新規チームのみ作成する', async () => {
    mocks.findMany.mockResolvedValue([{ name: 'Existing Team' }])

    const result = await syncTeamsFromGitHub({
      ...baseActorParams,
      mode: 'all',
      gitHubTeams: [
        { name: 'Existing Team', description: 'Already exists' },
        { name: 'New Team', description: 'Brand new' },
      ],
    })

    expect(result.created).toBe(1)
    expect(result.skipped).toBe(1)
    expect(result.createdTeams).toEqual([{ id: 'generated-id-1', name: 'New Team' }])
    expect(result.skippedTeams).toEqual(['Existing Team'])
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.TEAM_SYNC_GITHUB,
        resourceType: RESOURCE_TYPES.TEAM,
        after: expect.objectContaining({ name: 'New Team', source: 'github' }),
      }),
      mocks.tx,
    )
  })

  it('mode=selected で指定したチームのみ同期する', async () => {
    mocks.findMany.mockResolvedValue([])

    const result = await syncTeamsFromGitHub({
      ...baseActorParams,
      mode: 'selected',
      gitHubTeams: [
        { name: 'Team A', description: null },
        { name: 'Team B', description: 'B desc' },
        { name: 'Team C', description: 'C desc' },
      ],
      selectedTeamNames: ['Team A', 'Team C'],
    })

    expect(result.created).toBe(2)
    expect(result.skipped).toBe(0)
    expect(result.createdTeams).toHaveLength(2)
    expect(result.createdTeams.map((t) => t.name)).toEqual(['Team A', 'Team C'])
    expect(mocks.insert).toHaveBeenCalledTimes(2)
  })

  it('全チームが既に存在する場合、何も作成しない', async () => {
    mocks.findMany.mockResolvedValue([{ name: 'Team A' }, { name: 'Team B' }])

    const result = await syncTeamsFromGitHub({
      ...baseActorParams,
      mode: 'all',
      gitHubTeams: [
        { name: 'Team A', description: null },
        { name: 'Team B', description: null },
      ],
    })

    expect(result.created).toBe(0)
    expect(result.skipped).toBe(2)
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('GitHub チームが空の場合、何もしない', async () => {
    mocks.findMany.mockResolvedValue([])

    const result = await syncTeamsFromGitHub({
      ...baseActorParams,
      mode: 'all',
      gitHubTeams: [],
    })

    expect(result.created).toBe(0)
    expect(result.skipped).toBe(0)
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('同じ名前の GitHub チームが複数ある場合、最初のもののみ作成する', async () => {
    mocks.findMany.mockResolvedValue([])

    const result = await syncTeamsFromGitHub({
      ...baseActorParams,
      mode: 'all',
      gitHubTeams: [
        { name: 'Team A', description: 'First' },
        { name: 'Team A', description: 'Duplicate' },
      ],
    })

    expect(result.created).toBe(1)
    expect(result.skipped).toBe(1)
    expect(mocks.insert).toHaveBeenCalledTimes(1)
  })
})

describe('監査ログのトランザクション', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', name: 'Dev Team' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    const updateWhereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.deleteWhere.mockResolvedValue([])
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('createTeam は書き込みをトランザクションで囲む', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await createTeam({ ...baseActorParams, name: 'Dev Team' })

    expect(mocks.transactionStarted).toHaveBeenCalledTimes(1)
  })

  it('updateTeam は書き込みをトランザクションで囲む', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ id: 'team-1', name: 'Old', organizationId: 'org-1' })
      .mockResolvedValueOnce(undefined)

    await updateTeam({ ...baseActorParams, teamId: 'team-1', updates: { name: 'New' } })

    expect(mocks.transactionStarted).toHaveBeenCalledTimes(1)
  })

  it('addTeamMember は書き込みをトランザクションで囲む', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', organizationId: 'org-1' })
    mocks.findFirstTeamMembers.mockResolvedValue(undefined)

    await addTeamMember({ ...baseActorParams, teamId: 'team-1', userId: 'user-2' })

    expect(mocks.transactionStarted).toHaveBeenCalledTimes(1)
  })

  it('removeTeamMember は書き込みをトランザクションで囲む', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', organizationId: 'org-1' })
    mocks.findFirstTeamMembers.mockResolvedValue({ id: 'member-1' })

    await removeTeamMember({ ...baseActorParams, teamId: 'team-1', userId: 'user-2' })

    expect(mocks.transactionStarted).toHaveBeenCalledTimes(1)
  })

  it('syncTeamsFromGitHub は複数チームの作成を単一トランザクションで実行する', async () => {
    mocks.findMany.mockResolvedValue([])

    const result = await syncTeamsFromGitHub({
      ...baseActorParams,
      mode: 'all',
      gitHubTeams: [
        { name: 'Team A', description: null },
        { name: 'Team B', description: null },
        { name: 'Team C', description: null },
      ],
    })

    expect(result.created).toBe(3)
    // チームごとに個別トランザクションを張らない
    expect(mocks.transactionStarted).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(3)
    for (const call of mocks.createAuditLog.mock.calls) {
      expect(call[1]).toBe(mocks.tx)
    }
  })

  it('createTeam は重複エラー時にトランザクションを開始しない', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'existing', name: 'Dev Team' })

    await expect(createTeam({ ...baseActorParams, name: 'Dev Team' })).rejects.toThrow(
      TeamServiceError,
    )

    expect(mocks.transactionStarted).not.toHaveBeenCalled()
  })
})

describe('addTeamMember のテナント境界', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', teamId: 'team-1', userId: 'user-2' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('他組織のユーザーは NOT_FOUND で拒否する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', name: 'Dev Team', organizationId: 'org-1' })
    mocks.userBelongsToOrg.mockResolvedValueOnce(false)

    await expect(addTeamMember({
      ...baseActorParams,
      teamId: 'team-1',
      userId: 'user-from-other-org',
    })).rejects.toBeInstanceOf(TeamServiceError)

    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('検証は呼び出し元の organizationId で行われる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'team-1', name: 'Dev Team', organizationId: 'org-1' })
    mocks.findFirstTeamMembers.mockResolvedValue(undefined)

    await addTeamMember({
      ...baseActorParams,
      teamId: 'team-1',
      userId: 'user-2',
    })

    expect(mocks.userBelongsToOrg).toHaveBeenCalledWith('user-2', 'org-1')
  })
})
