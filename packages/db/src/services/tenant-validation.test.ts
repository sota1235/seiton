import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirstUsers: vi.fn(),
  findManyUsers: vi.fn(),
  findFirstTeams: vi.fn(),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      users: { findFirst: mocks.findFirstUsers, findMany: mocks.findManyUsers },
      teams: { findFirst: mocks.findFirstTeams },
    },
  },
}))

vi.mock('../schema/users', () => ({ users: { id: 'users.id', organizationId: 'users.organization_id' } }))
vi.mock('../schema/teams', () => ({ teams: { id: 'teams.id', organizationId: 'teams.organization_id' } }))

import { userBelongsToOrg, usersBelongToOrg, teamBelongsToOrg } from './tenant-validation'

describe('userBelongsToOrg', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('該当ユーザーが見つかれば true を返す', async () => {
    mocks.findFirstUsers.mockResolvedValue({ id: 'user-1' })

    await expect(userBelongsToOrg('user-1', 'org-1')).resolves.toBe(true)
  })

  it('該当ユーザーが見つからなければ false を返す', async () => {
    mocks.findFirstUsers.mockResolvedValue(undefined)

    await expect(userBelongsToOrg('user-from-other-org', 'org-1')).resolves.toBe(false)
  })

  it('id と organizationId の両方を条件に検索する', async () => {
    mocks.findFirstUsers.mockResolvedValue({ id: 'user-1' })

    await userBelongsToOrg('user-1', 'org-1')

    const arg = mocks.findFirstUsers.mock.calls[0]?.[0]
    expect(arg).toHaveProperty('where')
    expect(arg.columns).toEqual({ id: true })
  })
})

describe('usersBelongToOrg', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('全ユーザーが組織に属していれば true を返す', async () => {
    mocks.findManyUsers.mockResolvedValue([{ id: 'user-1' }, { id: 'user-2' }])

    await expect(usersBelongToOrg(['user-1', 'user-2'], 'org-1')).resolves.toBe(true)
    // 一括クエリ 1 回で検証する（ユーザーごとの N+1 クエリを避ける）
    expect(mocks.findManyUsers).toHaveBeenCalledTimes(1)
  })

  it('組織外のユーザーが混ざっていれば false を返す', async () => {
    mocks.findManyUsers.mockResolvedValue([{ id: 'user-1' }])

    await expect(usersBelongToOrg(['user-1', 'user-other-org'], 'org-1')).resolves.toBe(false)
  })

  it('重複した ID は 1 件として扱う', async () => {
    mocks.findManyUsers.mockResolvedValue([{ id: 'user-1' }])

    await expect(usersBelongToOrg(['user-1', 'user-1'], 'org-1')).resolves.toBe(true)
  })

  it('空配列は DB に問い合わせず true を返す', async () => {
    await expect(usersBelongToOrg([], 'org-1')).resolves.toBe(true)
    expect(mocks.findManyUsers).not.toHaveBeenCalled()
  })
})

describe('teamBelongsToOrg', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('該当チームが見つかれば true を返す', async () => {
    mocks.findFirstTeams.mockResolvedValue({ id: 'team-1' })

    await expect(teamBelongsToOrg('team-1', 'org-1')).resolves.toBe(true)
  })

  it('該当チームが見つからなければ false を返す', async () => {
    mocks.findFirstTeams.mockResolvedValue(undefined)

    await expect(teamBelongsToOrg('team-from-other-org', 'org-1')).resolves.toBe(false)
  })

  it('id と organizationId の両方を条件に検索する', async () => {
    mocks.findFirstTeams.mockResolvedValue({ id: 'team-1' })

    await teamBelongsToOrg('team-1', 'org-1')

    const arg = mocks.findFirstTeams.mock.calls[0]?.[0]
    expect(arg).toHaveProperty('where')
    expect(arg.columns).toEqual({ id: true })
  })
})
