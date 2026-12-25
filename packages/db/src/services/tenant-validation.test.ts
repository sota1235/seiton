import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'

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

import { userBelongsToOrg, usersBelongToOrg, teamBelongsToOrg } from './tenant-validation'

/** findFirst / findMany に渡された検索条件を、実際に発行される SQL にする */
function whereOf(mock: { mock: { calls: unknown[][] } }): { sql: string; params: unknown[] } {
  const arg = mock.mock.calls[0]?.[0] as { where: Parameters<PgDialect['sqlToQuery']>[0] }
  return new PgDialect().sqlToQuery(arg.where)
}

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
    expect(arg.columns).toEqual({ id: true })
    const where = whereOf(mocks.findFirstUsers)
    expect(where.sql).toContain('"users"."id" = $1')
    expect(where.sql).toContain('"users"."organization_id" = $2')
    expect(where.params).toEqual(['user-1', 'org-1'])
  })

  it('無効化されたユーザーは、組織に属していないものとして扱う', async () => {
    // サインインできない人を、新たに管理者・メンバーとして紐付けさせない
    mocks.findFirstUsers.mockResolvedValue(undefined)

    await userBelongsToOrg('user-1', 'org-1')

    expect(whereOf(mocks.findFirstUsers).sql).toBe(
      '("users"."id" = $1 and "users"."organization_id" = $2 and "users"."deactivated_at" is null)',
    )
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

  it('自組織の、無効化されていないユーザーだけを数える', async () => {
    // 無効化されたユーザーが 1 人でも混ざっていれば、返る行数が足りず false になる
    mocks.findManyUsers.mockResolvedValue([{ id: 'user-1' }])

    await expect(usersBelongToOrg(['user-1', 'user-deactivated'], 'org-1')).resolves.toBe(false)

    const where = whereOf(mocks.findManyUsers)
    expect(where.sql).toBe(
      '("users"."id" in ($1, $2) and "users"."organization_id" = $3 and "users"."deactivated_at" is null)',
    )
    expect(where.params).toEqual(['user-1', 'user-deactivated', 'org-1'])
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
