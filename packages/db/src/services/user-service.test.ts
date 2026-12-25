import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * ユーザーの管理操作（updateUserRole / deactivateUser / reactivateUser）のテスト。
 *
 * 「どの条件で絞ったか」ではなく「どの行が変わったか」と、同時に実行したときの結果を確かめるため、
 * drizzle の and / eq を行に対する述語に置き換え、メモリ上のテーブルに対して評価する。
 * テーブルは PostgreSQL（READ COMMITTED）を次の範囲で模している:
 * - 行ロック（SELECT ... FOR ...）を取った行と UPDATE した行は、そのトランザクションが終わるまで
 *   他のトランザクションを待たせる。待った後は、最新の行で条件を評価し直す
 * - トランザクション内の書き込みは、確定するまで他のトランザクションからは見えない
 * - トランザクションが例外で終わると、その中の書き込みは取り消される
 * 実際の PostgreSQL での挙動は E2E（apps/web/e2e/users.spec.ts）で確かめる。
 */

type Row = Record<string, unknown>
type Predicate = (row: Row) => boolean
type Table = { __table: 'users' | 'organizations' }

const mocks = vi.hoisted(() => ({
  state: {
    tables: {
      users: [] as Array<Record<string, unknown>>,
      organizations: [] as Array<Record<string, unknown>>,
    },
    /** `テーブル名:行の ID` → その行をロックしているトランザクション */
    lockOwners: new Map<string, number>(),
    waiters: [] as Array<() => void>,
    nextTxId: 1,
    /** 実行された操作の記録（順序の検証用） */
    events: [] as string[],
  },
  createAuditLog: vi.fn(),
  transaction: vi.fn(),
}))

vi.mock('drizzle-orm', () => ({
  eq: (column: string, value: unknown) => (row: Record<string, unknown>) => row[column] === value,
  and:
    (...predicates: Array<(row: Record<string, unknown>) => boolean>) =>
    (row: Record<string, unknown>) =>
      predicates.every((predicate) => predicate(row)),
  isNull: (column: string) => (row: Record<string, unknown>) => (row[column] ?? null) === null,
  isNotNull: (column: string) => (row: Record<string, unknown>) => (row[column] ?? null) !== null,
}))

vi.mock('../schema/users', () => ({
  users: {
    __table: 'users',
    id: 'id',
    organizationId: 'organizationId',
    email: 'email',
    role: 'role',
    slackUserId: 'slackUserId',
    deactivatedAt: 'deactivatedAt',
    sessionVersion: 'sessionVersion',
  },
}))

vi.mock('../schema/organizations', () => ({
  organizations: { __table: 'organizations', id: 'id' },
}))

vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

vi.mock('../index', () => {
  const { state } = mocks
  /** DB への往復を模して、他の処理に実行を譲る */
  const roundTrip = () => new Promise<void>((resolve) => setImmediate(resolve))

  /** トランザクション内の未確定の書き込み（行 → 書き込んだ値） */
  type Pending = Map<Row, Row>

  async function acquire(txId: number, table: Table, row: Row) {
    const key = `${table.__table}:${String(row['id'])}`
    while (state.lockOwners.has(key) && state.lockOwners.get(key) !== txId) {
      await new Promise<void>((resolve) => state.waiters.push(resolve))
    }
    state.lockOwners.set(key, txId)
  }

  function release(txId: number) {
    for (const [key, owner] of state.lockOwners) {
      if (owner === txId) state.lockOwners.delete(key)
    }
    for (const wake of state.waiters.splice(0)) wake()
  }

  /** txId = 0 はトランザクション外（1 文ごとに確定する） */
  function makeExecutor(txId: number, pending: Pending) {
    const label = txId === 0 ? 'db' : 'tx'
    /** このトランザクションから見える行（確定済みの値に、自分の未確定の書き込みを重ねたもの） */
    const view = (row: Row): Row => (pending.has(row) ? { ...row, ...pending.get(row) } : row)
    const endStatement = () => {
      if (txId === 0) release(0)
    }
    return {
      query: {
        users: {
          findFirst: async (args: { where: Predicate; columns?: Record<string, boolean> }) => {
            await roundTrip()
            state.events.push(`${label}:read`)
            const row = state.tables.users.find((candidate) => args.where(view(candidate)))
            if (!row) return undefined
            if (!args.columns) return { ...view(row) }
            return Object.fromEntries(Object.keys(args.columns).map((column) => [column, view(row)[column]]))
          },
        },
      },
      select: (columns: Record<string, string>) => ({
        from: (table: Table) => ({
          where: (predicate: Predicate) => ({
            for: async (mode: string) => {
              await roundTrip()
              state.events.push(`${label}:lock:${table.__table}:${mode}`)
              const candidates = state.tables[table.__table]
                .filter((row) => predicate(view(row)))
                .sort((a, b) => String(a['id']).localeCompare(String(b['id'])))
              const locked: Row[] = []
              for (const row of candidates) {
                await acquire(txId, table, row)
                // 待っている間に条件に合わなくなった行は結果に含めない
                if (predicate(view(row))) locked.push(row)
              }
              endStatement()
              return locked.map((row) =>
                Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, view(row)[column]])),
              )
            },
          }),
        }),
      }),
      update: (table: Table) => ({
        set: (values: Row) => ({
          where: (predicate: Predicate) => ({
            returning: async () => {
              await roundTrip()
              state.events.push(`${label}:update`)
              const targets = state.tables[table.__table].filter((row) => predicate(view(row)))
              const updated: Row[] = []
              for (const row of targets) {
                await acquire(txId, table, row)
                if (!predicate(view(row))) continue
                if (txId === 0) Object.assign(row, values)
                else pending.set(row, { ...pending.get(row), ...values })
                updated.push({ ...view(row) })
              }
              endStatement()
              return updated
            },
          }),
        }),
      }),
    }
  }

  mocks.transaction.mockImplementation(async (fn: (tx: ReturnType<typeof makeExecutor>) => Promise<unknown>) => {
    const txId = state.nextTxId++
    const pending: Pending = new Map()
    try {
      const result = await fn(makeExecutor(txId, pending))
      // 確定: ここで初めて他のトランザクションから見えるようになる
      for (const [row, values] of pending) Object.assign(row, values)
      return result
    } finally {
      // 例外で終わった場合、未確定の書き込みは捨てられる
      release(txId)
    }
  })

  return { db: { ...makeExecutor(0, new Map()), transaction: mocks.transaction } }
})

import { deactivateUser, reactivateUser, updateUserRole, UserServiceError } from './user-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

type UserRow = {
  id: string
  organizationId: string
  email: string
  role: 'admin' | 'member'
  deactivatedAt: Date | null
  sessionVersion: number
  updatedAt: Date
}

const EPOCH = new Date(0)
const DEACTIVATED_AT = new Date('2026-01-01T00:00:00.000Z')

/** 管理操作 1 回分の、DB への操作の順序（ロック → 操作者の確認 → 対象の読み取り → 更新） */
const MANAGEMENT_EVENTS = ['tx:lock:organizations:no key update', 'tx:read', 'tx:read', 'tx:update']

function seed(
  rows: Array<
    Pick<UserRow, 'id' | 'organizationId' | 'role'> & { deactivatedAt?: Date | null; sessionVersion?: number }
  >,
) {
  const { users, organizations } = mocks.state.tables
  users.length = 0
  organizations.length = 0
  for (const row of rows) {
    users.push({
      email: `${row.id}@example.com`,
      updatedAt: EPOCH,
      deactivatedAt: null,
      sessionVersion: 0,
      ...row,
    })
    if (!organizations.some((organization) => organization['id'] === row.organizationId)) {
      organizations.push({ id: row.organizationId })
    }
  }
}

function row(id: string): UserRow {
  return mocks.state.tables.users.find((candidate) => candidate['id'] === id) as unknown as UserRow
}

/** その組織の有効な管理者（無効化されていない admin）の ID */
function activeAdminIds(organizationId: string): string[] {
  return mocks.state.tables.users
    .filter(
      (candidate) =>
        candidate['organizationId'] === organizationId &&
        candidate['role'] === 'admin' &&
        (candidate['deactivatedAt'] ?? null) === null,
    )
    .map((candidate) => candidate['id'] as string)
}

async function settle<T>(promises: Array<Promise<T>>) {
  const results = await Promise.allSettled(promises)
  return {
    fulfilled: results.filter((result) => result.status === 'fulfilled').length,
    rejectedCodes: results
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) => (result.reason as { code?: string }).code ?? String(result.reason))
      .sort(),
  }
}

beforeEach(() => {
  mocks.createAuditLog.mockReset().mockResolvedValue(undefined)
  mocks.transaction.mockClear()
  mocks.state.lockOwners.clear()
  mocks.state.waiters.length = 0
  mocks.state.events.length = 0
  seed([
    { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
    { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
    { id: 'member-1', organizationId: 'org-1', role: 'member' },
    { id: 'gone-admin', organizationId: 'org-1', role: 'admin', deactivatedAt: DEACTIVATED_AT, sessionVersion: 3 },
    { id: 'gone-member', organizationId: 'org-1', role: 'member', deactivatedAt: DEACTIVATED_AT },
    { id: 'other-admin', organizationId: 'org-2', role: 'admin' },
    { id: 'other-member', organizationId: 'org-2', role: 'member' },
  ])
})

describe('updateUserRole', () => {
  it('ユーザーのロールを更新して audit log を記録する', async () => {
    const result = await updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'member-1',
      newRole: 'admin',
    })

    expect(result).toMatchObject({ id: 'member-1', role: 'admin' })
    expect(row('member-1').role).toBe('admin')
    expect(row('member-1').updatedAt).not.toBe(EPOCH)
    // ロールはアクセスのたびに DB から読むため、セッションを無効にする必要はない
    expect(row('member-1').sessionVersion).toBe(0)
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      {
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'admin-1',
        action: AUDIT_ACTIONS.USER_ROLE_UPDATE,
        resourceType: RESOURCE_TYPES.USER,
        resourceId: 'member-1',
        before: { role: 'member' },
        after: { role: 'admin' },
      },
      // ロールの変更と同じトランザクションで記録する
      expect.objectContaining({ update: expect.any(Function) }),
    )
  })

  it('自分自身のロール変更は SELF_ROLE_CHANGE エラーを投げる', async () => {
    const promise = updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'admin-1',
      newRole: 'member',
    })

    await expect(promise).rejects.toThrow(UserServiceError)
    await expect(promise).rejects.toMatchObject({ code: 'SELF_ROLE_CHANGE' })
    expect(row('admin-1').role).toBe('admin')
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('admin が複数いる場合は降格できる', async () => {
    const result = await updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'admin-2',
      newRole: 'member',
    })

    expect(result).toMatchObject({ id: 'admin-2', role: 'member' })
    expect(activeAdminIds('org-1')).toEqual(['admin-1'])
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ before: { role: 'admin' }, after: { role: 'member' } }),
      expect.anything(),
    )
  })

  it('無効化されている admin のロールも変更できる', async () => {
    seed([
      { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
      { id: 'gone-admin', organizationId: 'org-1', role: 'admin', deactivatedAt: DEACTIVATED_AT },
    ])

    await expect(updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'gone-admin',
      newRole: 'member',
    })).resolves.toMatchObject({ id: 'gone-admin', role: 'member' })

    expect(activeAdminIds('org-1')).toEqual(['admin-1'])
  })

  it('同じロールへの変更は、そのまま成功する', async () => {
    seed([
      { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
      { id: 'member-1', organizationId: 'org-1', role: 'member' },
    ])

    await expect(updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'member-1',
      newRole: 'member',
    })).resolves.toMatchObject({ id: 'member-1', role: 'member' })

    expect(activeAdminIds('org-1')).toEqual(['admin-1'])
  })

  it('ユーザーが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    await expect(updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'user-999',
      newRole: 'admin',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('他の組織のユーザーは NOT_FOUND になり、変更されない', async () => {
    await expect(updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'other-member',
      newRole: 'admin',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await expect(updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'other-admin',
      newRole: 'member',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(row('other-member').role).toBe('member')
    expect(row('other-admin').role).toBe('admin')
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('監査ログの記録に失敗したら、ロールの変更も取り消される', async () => {
    mocks.createAuditLog.mockRejectedValue(new Error('audit log failed'))

    await expect(updateUserRole({
      organizationId: 'org-1',
      actorId: 'admin-1',
      targetUserId: 'admin-2',
      newRole: 'member',
    })).rejects.toThrow('audit log failed')

    expect(row('admin-2').role).toBe('admin')
  })

  describe('操作者の確認', () => {
    it.each([
      ['member', 'member-1'],
      ['無効化された admin', 'gone-admin'],
      ['他の組織の admin', 'other-admin'],
      ['存在しないユーザー', 'user-999'],
    ])('%s が操作者の場合は FORBIDDEN になり、何も変更しない', async (_label, actorId) => {
      await expect(updateUserRole({
        organizationId: 'org-1',
        actorId,
        targetUserId: 'admin-2',
        newRole: 'member',
      })).rejects.toMatchObject({ code: 'FORBIDDEN' })

      // 昇格（管理者を減らさない変更）でも同じ
      await expect(updateUserRole({
        organizationId: 'org-1',
        actorId,
        targetUserId: 'gone-member',
        newRole: 'admin',
      })).rejects.toMatchObject({ code: 'FORBIDDEN' })

      expect(row('admin-2').role).toBe('admin')
      expect(row('gone-member').role).toBe('member')
      expect(mocks.createAuditLog).not.toHaveBeenCalled()
    })
  })

  describe('同時実行', () => {
    it('組織の行をロックしてから、操作者と対象を読んで更新する', async () => {
      await updateUserRole({
        organizationId: 'org-1',
        actorId: 'admin-1',
        targetUserId: 'admin-2',
        newRole: 'member',
      })

      // ロックより前に操作者を確かめると、同時に実行された操作の結果を見落とす
      expect(mocks.state.events).toEqual(MANAGEMENT_EVENTS)
    })

    it('昇格でも同じロックを取る（権限を失った操作者の、処理中のリクエストを通さないため）', async () => {
      await updateUserRole({
        organizationId: 'org-1',
        actorId: 'admin-1',
        targetUserId: 'member-1',
        newRole: 'admin',
      })

      expect(mocks.state.events).toEqual(MANAGEMENT_EVENTS)
    })

    it('2 人の admin が同時に互いを降格しても、admin が 0 人にならない', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
      ])

      const { fulfilled, rejectedCodes } = await settle([
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-1', newRole: 'member' }),
      ])

      // 後から処理された側は、待っている間に自分が降格されている
      expect(fulfilled).toBe(1)
      expect(rejectedCodes).toEqual(['FORBIDDEN'])
      expect(activeAdminIds('org-1')).toHaveLength(1)
      // 成功した変更だけが記録される
      expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    })

    it('3 人の admin が輪になって同時に降格し合っても、admin が 1 人は残る', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-3', organizationId: 'org-1', role: 'admin' },
      ])

      const { fulfilled } = await settle([
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-3', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-3', targetUserId: 'admin-1', newRole: 'member' }),
      ])

      expect(fulfilled).toBeGreaterThanOrEqual(1)
      expect(activeAdminIds('org-1').length).toBeGreaterThanOrEqual(1)
      expect(mocks.createAuditLog).toHaveBeenCalledTimes(fulfilled)
    })

    it('降格された admin が同時に出していた別の変更は通らない', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-3', organizationId: 'org-1', role: 'admin' },
        { id: 'member-1', organizationId: 'org-1', role: 'member' },
      ])

      // admin-1 が admin-2 を降格するのと同時に、admin-2 が admin-3 の降格と member-1 の昇格を出す
      const { fulfilled, rejectedCodes } = await settle([
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-3', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'member-1', newRole: 'admin' }),
      ])

      expect(fulfilled).toBe(1)
      expect(rejectedCodes).toEqual(['FORBIDDEN', 'FORBIDDEN'])
      expect(activeAdminIds('org-1')).toEqual(['admin-1', 'admin-3'])
      expect(row('member-1').role).toBe('member')
    })

    it('同じ admin を同時に降格しても、1 人残っていればどちらも成功する', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-3', organizationId: 'org-1', role: 'admin' },
      ])

      const { fulfilled } = await settle([
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-3', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-3', newRole: 'member' }),
      ])

      expect(fulfilled).toBe(2)
      expect(activeAdminIds('org-1')).toEqual(['admin-1', 'admin-2'])
    })

    it('別の組織での降格は互いに待たせず、それぞれの組織の人数で判定する', async () => {
      seed([
        { id: 'a-1', organizationId: 'org-1', role: 'admin' },
        { id: 'a-2', organizationId: 'org-1', role: 'admin' },
        { id: 'b-1', organizationId: 'org-2', role: 'admin' },
        { id: 'b-2', organizationId: 'org-2', role: 'admin' },
      ])

      const { fulfilled } = await settle([
        updateUserRole({ organizationId: 'org-1', actorId: 'a-1', targetUserId: 'a-2', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-2', actorId: 'b-1', targetUserId: 'b-2', newRole: 'member' }),
      ])

      expect(fulfilled).toBe(2)
      expect(activeAdminIds('org-1')).toEqual(['a-1'])
      expect(activeAdminIds('org-2')).toEqual(['b-1'])
    })
  })
})

describe('deactivateUser', () => {
  it('ユーザーを無効化して audit log を記録する', async () => {
    const result = await deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'member-1' })

    const deactivatedAt = row('member-1').deactivatedAt
    expect(deactivatedAt).toBeInstanceOf(Date)
    expect(result).toMatchObject({ id: 'member-1', deactivatedAt })
    expect(row('member-1').updatedAt).toEqual(deactivatedAt)
    // ロールは変えない（有効化したときに元へ戻る）
    expect(row('member-1').role).toBe('member')
    // それまでに発行したセッションを無効にする
    expect(row('member-1').sessionVersion).toBe(1)
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      {
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'admin-1',
        action: AUDIT_ACTIONS.USER_DEACTIVATE,
        resourceType: RESOURCE_TYPES.USER,
        resourceId: 'member-1',
        before: { deactivatedAt: null },
        after: { deactivatedAt: deactivatedAt?.toISOString() },
      },
      expect.objectContaining({ update: expect.any(Function) }),
    )
  })

  it('他の admin がいれば admin も無効化できる', async () => {
    await deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2' })

    expect(row('admin-2').deactivatedAt).toBeInstanceOf(Date)
    expect(row('admin-2').role).toBe('admin')
    expect(activeAdminIds('org-1')).toEqual(['admin-1'])
  })

  it('自分自身は無効化できない', async () => {
    const promise = deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-1' })

    await expect(promise).rejects.toThrow(UserServiceError)
    await expect(promise).rejects.toMatchObject({ code: 'SELF_DEACTIVATE' })
    expect(row('admin-1').deactivatedAt).toBeNull()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('すでに無効なユーザーには何もしない（時刻を上書きせず、audit log も残さない）', async () => {
    const result = await deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'gone-member' })

    expect(result).toMatchObject({ id: 'gone-member', deactivatedAt: DEACTIVATED_AT })
    expect(row('gone-member').deactivatedAt).toBe(DEACTIVATED_AT)
    expect(row('gone-member').updatedAt).toBe(EPOCH)
    expect(row('gone-member').sessionVersion).toBe(0)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('ユーザーが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    await expect(
      deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'user-999' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('他の組織のユーザーは NOT_FOUND になり、無効化されない', async () => {
    await expect(
      deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'other-member' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(row('other-member').deactivatedAt).toBeNull()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it.each([
    ['member', 'member-1'],
    ['無効化された admin', 'gone-admin'],
    ['他の組織の admin', 'other-admin'],
  ])('%s が操作者の場合は FORBIDDEN になり、無効化されない', async (_label, actorId) => {
    await expect(
      deactivateUser({ organizationId: 'org-1', actorId, targetUserId: 'admin-2' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    expect(row('admin-2').deactivatedAt).toBeNull()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('監査ログの記録に失敗したら、無効化も取り消される', async () => {
    mocks.createAuditLog.mockRejectedValue(new Error('audit log failed'))

    await expect(
      deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'member-1' }),
    ).rejects.toThrow('audit log failed')

    expect(row('member-1').deactivatedAt).toBeNull()
    expect(row('member-1').sessionVersion).toBe(0)
  })

  it('無効化と有効化を繰り返すたびに、セッションの世代が進む', async () => {
    seed([
      { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
      { id: 'member-1', organizationId: 'org-1', role: 'member', sessionVersion: 4 },
    ])
    const params = { organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'member-1' }

    await deactivateUser(params)
    expect(row('member-1').sessionVersion).toBe(5)
    await reactivateUser(params)
    await deactivateUser(params)
    expect(row('member-1').sessionVersion).toBe(6)
    // 操作者のセッションには影響しない
    expect(row('admin-1').sessionVersion).toBe(0)
  })

  it('組織の行をロックしてから、操作者と対象を読んで更新する', async () => {
    await deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'member-1' })

    expect(mocks.state.events).toEqual(MANAGEMENT_EVENTS)
  })

  describe('同時実行', () => {
    it('2 人の admin が同時に互いを無効化しても、有効な admin が 0 人にならない', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
      ])

      const { fulfilled, rejectedCodes } = await settle([
        deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2' }),
        deactivateUser({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-1' }),
      ])

      expect(fulfilled).toBe(1)
      expect(rejectedCodes).toEqual(['FORBIDDEN'])
      expect(activeAdminIds('org-1')).toHaveLength(1)
      expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    })

    it('無効化と降格が同時に互いへ向けられても、有効な admin が 0 人にならない', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
      ])

      const { fulfilled } = await settle([
        deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-1', newRole: 'member' }),
      ])

      expect(fulfilled).toBe(1)
      expect(activeAdminIds('org-1')).toHaveLength(1)
    })

    it('無効化された admin が同時に出していた無効化は通らない', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-3', organizationId: 'org-1', role: 'admin' },
      ])

      // admin-1 が admin-2 を無効化するのと同時に、admin-2 が admin-3 を無効化しようとする
      const { fulfilled, rejectedCodes } = await settle([
        deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2' }),
        deactivateUser({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-3' }),
      ])

      expect(fulfilled).toBe(1)
      expect(rejectedCodes).toEqual(['FORBIDDEN'])
      expect(activeAdminIds('org-1')).toEqual(['admin-1', 'admin-3'])
    })

    it('同じユーザーを同時に無効化しても、記録は 1 回だけ残る', async () => {
      const { fulfilled } = await settle([
        deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'member-1' }),
        deactivateUser({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'member-1' }),
      ])

      expect(fulfilled).toBe(2)
      expect(row('member-1').deactivatedAt).toBeInstanceOf(Date)
      expect(row('member-1').sessionVersion).toBe(1)
      expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    })
  })
})

describe('reactivateUser', () => {
  it('無効化されたユーザーを有効に戻して audit log を記録する', async () => {
    const result = await reactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'gone-admin' })

    expect(result).toMatchObject({ id: 'gone-admin', deactivatedAt: null, role: 'admin' })
    expect(row('gone-admin').deactivatedAt).toBeNull()
    expect(row('gone-admin').updatedAt).not.toBe(EPOCH)
    // 世代は無効化で進めたまま戻さない（無効化より前のセッションは、有効化しても使えるようにならない）
    expect(row('gone-admin').sessionVersion).toBe(3)
    // 無効化の前のロールのまま戻る
    expect(activeAdminIds('org-1')).toEqual(['admin-1', 'admin-2', 'gone-admin'])
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      {
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'admin-1',
        action: AUDIT_ACTIONS.USER_REACTIVATE,
        resourceType: RESOURCE_TYPES.USER,
        resourceId: 'gone-admin',
        before: { deactivatedAt: DEACTIVATED_AT.toISOString() },
        after: { deactivatedAt: null },
      },
      expect.objectContaining({ update: expect.any(Function) }),
    )
  })

  it('すでに有効なユーザーには何もしない', async () => {
    const result = await reactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'member-1' })

    expect(result).toMatchObject({ id: 'member-1', deactivatedAt: null })
    expect(row('member-1').updatedAt).toBe(EPOCH)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('ユーザーが見つからない場合・他の組織のユーザーの場合は NOT_FOUND エラーを投げる', async () => {
    seed([
      { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
      { id: 'other-gone', organizationId: 'org-2', role: 'member', deactivatedAt: DEACTIVATED_AT },
    ])

    await expect(
      reactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'user-999' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(
      reactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'other-gone' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(row('other-gone').deactivatedAt).toBe(DEACTIVATED_AT)
  })

  it.each([
    ['member', 'member-1'],
    ['無効化された admin（自分自身を戻そうとする場合を含む）', 'gone-admin'],
    ['他の組織の admin', 'other-admin'],
  ])('%s が操作者の場合は FORBIDDEN になり、有効化されない', async (_label, actorId) => {
    await expect(
      reactivateUser({ organizationId: 'org-1', actorId, targetUserId: 'gone-admin' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    expect(row('gone-admin').deactivatedAt).toBe(DEACTIVATED_AT)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('無効化された admin が同時に出していた有効化は通らない', async () => {
    // admin-1 が admin-2 を無効化するのと同時に、admin-2 が無効化済みの gone-admin を戻そうとする
    const { fulfilled, rejectedCodes } = await settle([
      deactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2' }),
      reactivateUser({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'gone-admin' }),
    ])

    expect(fulfilled).toBe(1)
    expect(rejectedCodes).toEqual(['FORBIDDEN'])
    expect(row('gone-admin').deactivatedAt).toBe(DEACTIVATED_AT)
  })

  it('同じユーザーを同時に有効化しても、記録は 1 回だけ残る', async () => {
    const { fulfilled } = await settle([
      reactivateUser({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'gone-member' }),
      reactivateUser({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'gone-member' }),
    ])

    expect(fulfilled).toBe(2)
    expect(row('gone-member').deactivatedAt).toBeNull()
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
  })
})
