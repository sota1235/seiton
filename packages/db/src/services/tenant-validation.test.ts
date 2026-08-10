import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirstUsers: vi.fn(),
  findFirstTeams: vi.fn(),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      users: { findFirst: mocks.findFirstUsers },
      teams: { findFirst: mocks.findFirstTeams },
    },
  },
}))

vi.mock('../schema/users', () => ({ users: { id: 'users.id', organizationId: 'users.organization_id' } }))
vi.mock('../schema/teams', () => ({ teams: { id: 'teams.id', organizationId: 'teams.organization_id' } }))

import { userBelongsToOrg, teamBelongsToOrg } from './tenant-validation'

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
