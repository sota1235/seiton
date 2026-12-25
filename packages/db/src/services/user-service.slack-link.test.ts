import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Slack ユーザーの対応付け（findUserBySlackUserId / linkSlackUserByEmail）のテスト。
 *
 * 「どの条件で絞ったか」ではなく「どの行が返り、どの行が書き換わったか」を確かめるため、
 * drizzle の and / eq を行に対する述語に置き換え、メモリ上の users テーブルに対して評価する。
 */

type UserRow = {
  id: string
  organizationId: string
  email: string
  slackUserId: string | null
  deactivatedAt: Date | null
  updatedAt: Date
}

const mocks = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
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
  // このファイルで扱う関数は使わないが、user-service が import するため定義しておく
  isNotNull: (column: string) => (row: Record<string, unknown>) => (row[column] ?? null) !== null,
  asc: (column: string) => column,
}))

vi.mock('../schema/users', () => ({
  users: {
    id: 'id',
    organizationId: 'organizationId',
    email: 'email',
    slackUserId: 'slackUserId',
    deactivatedAt: 'deactivatedAt',
  },
}))

vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

vi.mock('../index', () => {
  const findFirst = async (args: { where: (row: Record<string, unknown>) => boolean; columns: Record<string, boolean> }) => {
    const row = mocks.rows.find((candidate) => args.where(candidate))
    if (!row) return undefined
    // 実際のクエリと同じく、指定した列だけを返す
    return Object.fromEntries(Object.keys(args.columns).map((column) => [column, row[column]]))
  }
  const executor = {
    query: { users: { findFirst } },
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: async (predicate: (row: Record<string, unknown>) => boolean) => {
          for (const row of mocks.rows) {
            if (predicate(row)) Object.assign(row, values)
          }
        },
      }),
    }),
  }
  mocks.transaction.mockImplementation(async (fn: (tx: typeof executor) => Promise<unknown>) => fn(executor))
  return { db: { ...executor, transaction: mocks.transaction } }
})

import { findUserBySlackUserId, linkSlackUserByEmail } from './user-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const EPOCH = new Date(0)
const DEACTIVATED_AT = new Date('2026-01-01T00:00:00.000Z')

function seed(rows: Array<Partial<UserRow> & Pick<UserRow, 'id' | 'organizationId' | 'email'>>) {
  mocks.rows.length = 0
  for (const row of rows) {
    mocks.rows.push({ slackUserId: null, deactivatedAt: null, updatedAt: EPOCH, ...row })
  }
}

function row(id: string): UserRow {
  return mocks.rows.find((candidate) => candidate['id'] === id) as unknown as UserRow
}

beforeEach(() => {
  mocks.createAuditLog.mockReset().mockResolvedValue(undefined)
  mocks.transaction.mockClear()
  seed([
    { id: 'user-a1', organizationId: 'org-a', email: 'alice@a.example', slackUserId: 'UALICE0001' },
    { id: 'user-a2', organizationId: 'org-a', email: 'bob@a.example' },
    { id: 'user-b1', organizationId: 'org-b', email: 'carol@b.example', slackUserId: 'UCAROL0001' },
    // 無効化されたユーザー（対応付け済み / 未対応付け）
    {
      id: 'user-a3',
      organizationId: 'org-a',
      email: 'dave@a.example',
      slackUserId: 'UDAVE00001',
      deactivatedAt: DEACTIVATED_AT,
    },
    { id: 'user-a4', organizationId: 'org-a', email: 'erin@a.example', deactivatedAt: DEACTIVATED_AT },
  ])
})

describe('findUserBySlackUserId', () => {
  it('同じ組織で対応付いているユーザーを返す', async () => {
    expect(await findUserBySlackUserId('org-a', 'UALICE0001')).toEqual({ id: 'user-a1' })
  })

  it('対応付いているユーザーがいなければ null を返す', async () => {
    expect(await findUserBySlackUserId('org-a', 'UNOBODY001')).toBeNull()
  })

  it('他の組織で対応付いているユーザーは返さない', async () => {
    expect(await findUserBySlackUserId('org-a', 'UCAROL0001')).toBeNull()
    expect(await findUserBySlackUserId('org-b', 'UALICE0001')).toBeNull()
  })

  it('無効化されたユーザーは、対応付いていても返さない', async () => {
    // Slack には残っている人の操作を、seiton の利用者の操作として記録しない
    expect(await findUserBySlackUserId('org-a', 'UDAVE00001')).toBeNull()
  })
})

describe('linkSlackUserByEmail', () => {
  it('メールアドレスが一致するユーザーに Slack のユーザー ID を対応付ける', async () => {
    const result = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: 'bob@a.example',
      slackUserId: 'UBOB000001',
    })

    expect(result).toEqual({ id: 'user-a2' })
    expect(row('user-a2').slackUserId).toBe('UBOB000001')
    expect(row('user-a2').updatedAt).not.toBe(EPOCH)
    // 以後は Slack のユーザー ID だけで引ける
    expect(await findUserBySlackUserId('org-a', 'UBOB000001')).toEqual({ id: 'user-a2' })
  })

  it('対応付けを監査ログに残す（操作者はシステム）', async () => {
    await linkSlackUserByEmail({ organizationId: 'org-a', email: 'bob@a.example', slackUserId: 'UBOB000001' })

    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      {
        organizationId: 'org-a',
        actorType: 'system',
        actorId: null,
        action: AUDIT_ACTIONS.USER_SLACK_LINK,
        resourceType: RESOURCE_TYPES.USER,
        resourceId: 'user-a2',
        before: { slackUserId: null },
        after: { slackUserId: 'UBOB000001' },
      },
      expect.anything(),
    )
  })

  it('更新と監査ログを同じトランザクションで実行する', async () => {
    await linkSlackUserByEmail({ organizationId: 'org-a', email: 'bob@a.example', slackUserId: 'UBOB000001' })

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    // 監査ログにはトランザクションの実行コンテキストを渡している
    expect(mocks.createAuditLog.mock.calls[0]?.[1]).toHaveProperty('update')
  })

  it('一致するユーザーがいなければ何も書き込まず null を返す', async () => {
    const result = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: 'stranger@a.example',
      slackUserId: 'USTRANGER1',
    })

    expect(result).toBeNull()
    expect(mocks.rows.every((candidate) => candidate['slackUserId'] !== 'USTRANGER1')).toBe(true)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('メールアドレスが一致しても、他の組織のユーザーには対応付けない', async () => {
    // carol は org-b のユーザー。Slack を接続している組織（org-a）からは対応付かない
    const result = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: 'carol@b.example',
      slackUserId: 'UATTACKER1',
    })

    expect(result).toBeNull()
    expect(row('user-b1').slackUserId).toBe('UCAROL0001')
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('メールアドレスが一致しても、無効化されたユーザーには対応付けない', async () => {
    const unlinked = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: 'erin@a.example',
      slackUserId: 'UERIN00001',
    })
    // すでに対応付いている場合も、そのユーザーを返さない
    const linked = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: 'dave@a.example',
      slackUserId: 'UDAVE00001',
    })

    expect(unlinked).toBeNull()
    expect(linked).toBeNull()
    expect(row('user-a4').slackUserId).toBeNull()
    expect(row('user-a4').updatedAt).toBe(EPOCH)
    expect(row('user-a3').updatedAt).toBe(EPOCH)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('メールアドレスは前後の空白と大文字小文字を無視して照合する', async () => {
    const result = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: '  Bob@A.Example ',
      slackUserId: 'UBOB000001',
    })

    expect(result).toEqual({ id: 'user-a2' })
    expect(row('user-a2').slackUserId).toBe('UBOB000001')
  })

  it('すでに同じ ID が対応付いている場合は書き込まない', async () => {
    const result = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: 'alice@a.example',
      slackUserId: 'UALICE0001',
    })

    expect(result).toEqual({ id: 'user-a1' })
    expect(row('user-a1').updatedAt).toBe(EPOCH)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('別の ID が対応付いていた場合は置き換え、変更前の値を監査ログに残す', async () => {
    // Slack のアカウントを作り直した場合など
    const result = await linkSlackUserByEmail({
      organizationId: 'org-a',
      email: 'alice@a.example',
      slackUserId: 'UALICE0002',
    })

    expect(result).toEqual({ id: 'user-a1' })
    expect(row('user-a1').slackUserId).toBe('UALICE0002')
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        before: { slackUserId: 'UALICE0001' },
        after: { slackUserId: 'UALICE0002' },
      }),
      expect.anything(),
    )
  })

  it('対応付けるユーザー以外の行は書き換えない', async () => {
    await linkSlackUserByEmail({ organizationId: 'org-a', email: 'bob@a.example', slackUserId: 'UBOB000001' })

    expect(row('user-a1').slackUserId).toBe('UALICE0001')
    expect(row('user-b1').slackUserId).toBe('UCAROL0001')
  })

  it('メールアドレスが空の場合は検索せず null を返す', async () => {
    expect(await linkSlackUserByEmail({ organizationId: 'org-a', email: '   ', slackUserId: 'UBOB000001' })).toBeNull()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('監査ログの記録に失敗した場合は例外を伝播する（トランザクションをロールバックさせる）', async () => {
    mocks.createAuditLog.mockRejectedValue(new Error('audit insert failed'))

    await expect(
      linkSlackUserByEmail({ organizationId: 'org-a', email: 'bob@a.example', slackUserId: 'UBOB000001' }),
    ).rejects.toThrow('audit insert failed')
  })
})
