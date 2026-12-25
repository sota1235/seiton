import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * ロール変更（updateUserRole）のテスト。
 *
 * 「どの条件で絞ったか」ではなく「どの行が変わったか」と、同時に実行したときの結果を確かめるため、
 * drizzle の and / eq を行に対する述語に置き換え、メモリ上の users テーブルに対して評価する。
 * テーブルは PostgreSQL の行ロックを次の範囲で模している:
 * - FOR UPDATE で取った行と UPDATE した行は、そのトランザクションが終わるまで他のトランザクションを待たせる
 * - 待った後は、最新の行で条件を評価し直す（READ COMMITTED）
 * - トランザクションが例外で終わると、その中の書き込みは取り消される
 * 実際の PostgreSQL での挙動は E2E（apps/web/e2e/users.spec.ts）で確かめる。
 */

type Row = Record<string, unknown>
type Predicate = (row: Row) => boolean

const mocks = vi.hoisted(() => ({
  state: {
    rows: [] as Array<Record<string, unknown>>,
    /** 行の ID → その行をロックしているトランザクション */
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
  asc: (column: string) => column,
}))

vi.mock('../schema/users', () => ({
  users: { id: 'id', organizationId: 'organizationId', email: 'email', role: 'role', slackUserId: 'slackUserId' },
}))

vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

vi.mock('../index', () => {
  const { state } = mocks
  /** DB への往復を模して、他の処理に実行を譲る */
  const roundTrip = () => new Promise<void>((resolve) => setImmediate(resolve))

  type Undo = Array<{ row: Row; before: Row }>

  async function acquire(txId: number, row: Row) {
    const id = row['id'] as string
    while (state.lockOwners.has(id) && state.lockOwners.get(id) !== txId) {
      await new Promise<void>((resolve) => state.waiters.push(resolve))
    }
    state.lockOwners.set(id, txId)
  }

  function release(txId: number) {
    for (const [id, owner] of state.lockOwners) {
      if (owner === txId) state.lockOwners.delete(id)
    }
    for (const wake of state.waiters.splice(0)) wake()
  }

  /** txId = 0 はトランザクション外（1 文ごとに確定する） */
  function makeExecutor(txId: number, undo: Undo) {
    const label = txId === 0 ? 'db' : 'tx'
    const done = () => {
      if (txId === 0) release(0)
    }
    return {
      query: {
        users: {
          findFirst: async (args: { where: Predicate; columns?: Record<string, boolean> }) => {
            await roundTrip()
            state.events.push(`${label}:read`)
            const row = state.rows.find((candidate) => args.where(candidate))
            if (!row) return undefined
            if (!args.columns) return { ...row }
            return Object.fromEntries(Object.keys(args.columns).map((column) => [column, row[column]]))
          },
        },
      },
      select: (columns: Record<string, string>) => ({
        from: () => ({
          where: (predicate: Predicate) => ({
            orderBy: () => ({
              for: async (mode: string) => {
                await roundTrip()
                state.events.push(`${label}:lock:${mode}`)
                const candidates = state.rows
                  .filter(predicate)
                  .sort((a, b) => String(a['id']).localeCompare(String(b['id'])))
                const locked: Row[] = []
                for (const row of candidates) {
                  await acquire(txId, row)
                  // 待っている間に条件に合わなくなった行は結果に含めない
                  if (predicate(row)) locked.push(row)
                }
                done()
                return locked.map((row) =>
                  Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, row[column]])),
                )
              },
            }),
          }),
        }),
      }),
      update: () => ({
        set: (values: Row) => ({
          where: (predicate: Predicate) => ({
            returning: async () => {
              await roundTrip()
              state.events.push(`${label}:update`)
              const targets = state.rows.filter(predicate)
              const updated: Row[] = []
              for (const row of targets) {
                await acquire(txId, row)
                if (!predicate(row)) continue
                undo.push({ row, before: { ...row } })
                Object.assign(row, values)
                updated.push({ ...row })
              }
              done()
              return updated
            },
          }),
        }),
      }),
    }
  }

  mocks.transaction.mockImplementation(async (fn: (tx: ReturnType<typeof makeExecutor>) => Promise<unknown>) => {
    const txId = state.nextTxId++
    const undo: Undo = []
    try {
      return await fn(makeExecutor(txId, undo))
    } catch (err) {
      for (const { row, before } of undo.reverse()) Object.assign(row, before)
      throw err
    } finally {
      release(txId)
    }
  })

  return { db: { ...makeExecutor(0, []), transaction: mocks.transaction } }
})

import { updateUserRole, UserServiceError } from './user-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

type UserRow = { id: string; organizationId: string; email: string; role: 'admin' | 'member'; updatedAt: Date }

const EPOCH = new Date(0)

function seed(rows: Array<Pick<UserRow, 'id' | 'organizationId' | 'role'>>) {
  mocks.state.rows.length = 0
  for (const row of rows) {
    mocks.state.rows.push({ email: `${row.id}@example.com`, updatedAt: EPOCH, ...row })
  }
}

function row(id: string): UserRow {
  return mocks.state.rows.find((candidate) => candidate['id'] === id) as unknown as UserRow
}

function adminIds(organizationId: string): string[] {
  return mocks.state.rows
    .filter((candidate) => candidate['organizationId'] === organizationId && candidate['role'] === 'admin')
    .map((candidate) => candidate['id'] as string)
}

async function settle<T>(promises: Array<Promise<T>>) {
  const results = await Promise.allSettled(promises)
  return {
    fulfilled: results.filter((result) => result.status === 'fulfilled').length,
    rejectedCodes: results
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map((result) => (result.reason as { code?: string }).code ?? String(result.reason)),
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
    expect(adminIds('org-1')).toEqual(['admin-1'])
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ before: { role: 'admin' }, after: { role: 'member' } }),
      expect.anything(),
    )
  })

  it('最後の admin を降格しようとすると LAST_ADMIN エラーを投げ、何も変更しない', async () => {
    seed([
      { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
      { id: 'member-1', organizationId: 'org-1', role: 'member' },
    ])

    await expect(updateUserRole({
      organizationId: 'org-1',
      actorId: 'member-1',
      targetUserId: 'admin-1',
      newRole: 'member',
    })).rejects.toMatchObject({ code: 'LAST_ADMIN' })

    expect(row('admin-1').role).toBe('admin')
    expect(row('admin-1').updatedAt).toBe(EPOCH)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('他の組織の admin は人数に数えない', async () => {
    // org-2 の admin は other-admin だけ。org-1 に admin が何人いても降格できない
    await expect(updateUserRole({
      organizationId: 'org-2',
      actorId: 'other-member',
      targetUserId: 'other-admin',
      newRole: 'member',
    })).rejects.toMatchObject({ code: 'LAST_ADMIN' })

    expect(row('other-admin').role).toBe('admin')
  })

  it('member を member のままにする変更は、admin が 1 人でも拒否しない', async () => {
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

    expect(adminIds('org-1')).toEqual(['admin-1'])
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

  describe('管理者の人数の確認', () => {
    it('降格では、トランザクション内で admin の行をロックしてから対象を読む', async () => {
      await updateUserRole({
        organizationId: 'org-1',
        actorId: 'admin-1',
        targetUserId: 'admin-2',
        newRole: 'member',
      })

      // ロックの外で数えると同時実行で管理者が 0 人になる。対象を先にロックするとデッドロックする
      expect(mocks.state.events).toEqual(['tx:lock:update', 'tx:read', 'tx:update'])
    })

    it('昇格では admin の行をロックしない（管理者は減らない）', async () => {
      await updateUserRole({
        organizationId: 'org-1',
        actorId: 'admin-1',
        targetUserId: 'member-1',
        newRole: 'admin',
      })

      expect(mocks.state.events).toEqual(['tx:read', 'tx:update'])
    })

    it('2 人の admin が同時に互いを降格しても、admin が 0 人にならない', async () => {
      const { fulfilled, rejectedCodes } = await settle([
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-1', newRole: 'member' }),
      ])

      expect(fulfilled).toBe(1)
      expect(rejectedCodes).toEqual(['LAST_ADMIN'])
      expect(adminIds('org-1')).toHaveLength(1)
      // 成功した変更だけが記録される
      expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    })

    it('3 人の admin が輪になって同時に降格し合っても、admin が 1 人は残る', async () => {
      seed([
        { id: 'admin-1', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-2', organizationId: 'org-1', role: 'admin' },
        { id: 'admin-3', organizationId: 'org-1', role: 'admin' },
      ])

      const { fulfilled, rejectedCodes } = await settle([
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-1', targetUserId: 'admin-2', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-2', targetUserId: 'admin-3', newRole: 'member' }),
        updateUserRole({ organizationId: 'org-1', actorId: 'admin-3', targetUserId: 'admin-1', newRole: 'member' }),
      ])

      expect(fulfilled).toBe(2)
      expect(rejectedCodes).toEqual(['LAST_ADMIN'])
      expect(adminIds('org-1')).toHaveLength(1)
      expect(mocks.createAuditLog).toHaveBeenCalledTimes(2)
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
      expect(adminIds('org-1')).toEqual(['admin-1', 'admin-2'])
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
      expect(adminIds('org-1')).toEqual(['a-1'])
      expect(adminIds('org-2')).toEqual(['b-1'])
    })
  })
})
