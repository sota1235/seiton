import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  ONEPASSWORD_SYNC_TARGET_MAX_APPROVED,
  auditLogs,
  db,
  deleteOnePasswordSyncTarget,
  integrations,
  onepasswordSyncTargets,
  organizations,
  updateOnePasswordSyncTargetStatuses,
  users,
} from '../index'

/**
 * 承認したアイテムだけが台帳に載る。選んでいないアイテムまで状態が変わらないことは
 * where 句で決まるため、実 DB で確かめる（組織の分離は tenant-isolation.integration.test.ts）
 */
describe('1Password の同期対象（実 DB）', () => {
  let organizationId: string
  let integrationId: string
  let otherIntegrationId: string
  let userId: string

  beforeEach(async () => {
    ;[organizationId, integrationId, otherIntegrationId, userId] = [createId(), createId(), createId(), createId()]
    await db.insert(organizations).values({ id: organizationId, name: 'itest' })
    await db.insert(users).values({ id: userId, organizationId, email: `${userId}@example.com`, name: 'itest' })
    await db.insert(integrations).values(
      [integrationId, otherIntegrationId].map((id) => ({
        id, organizationId, type: 'onepassword', status: 'active', displayName: 'itest', config: {},
      })),
    )
  })

  async function addTargets(status: string, count = 1, target = integrationId): Promise<string[]> {
    const rows = Array.from({ length: count }, () => {
      const id = createId()
      return { id, organizationId, integrationId: target, vaultId: 'v', itemId: id, vaultName: 'Vault', itemTitle: 'Item', status }
    })
    await db.insert(onepasswordSyncTargets).values(rows)
    return rows.map(({ id }) => id)
  }

  const base = () => ({ organizationId, integrationId, actor: { actorType: 'user', actorId: userId } as const })
  const update = (updates: [id: string, status: 'pending' | 'approved' | 'dismissed'][]) =>
    updateOnePasswordSyncTargetStatuses({ ...base(), updates: updates.map(([id, status]) => ({ id, status })) })

  async function statuses(): Promise<Record<string, string>> {
    const rows = await db.select().from(onepasswordSyncTargets).where(eq(onepasswordSyncTargets.organizationId, organizationId))
    return Object.fromEntries(rows.map(({ id, status }) => [id, status]))
  }
  const logActions = async () =>
    (await db.select().from(auditLogs).where(eq(auditLogs.organizationId, organizationId))).map(({ action }) => action).sort()

  it('選んだアイテムだけを、それぞれの状態に変える', async () => {
    const [approve, dismiss, untouched] = (await addTargets('pending', 3)) as [string, string, string]
    const [release] = (await addTargets('approved')) as [string]

    await update([[approve, 'approved'], [dismiss, 'dismissed'], [release, 'dismissed']])

    expect(await statuses()).toEqual({
      [approve]: 'approved', [dismiss]: 'dismissed', [release]: 'dismissed', [untouched]: 'pending',
    })
    const [row] = await db.select().from(onepasswordSyncTargets).where(eq(onepasswordSyncTargets.id, approve))
    expect(row).toMatchObject({ approvedByUserId: userId, approvedAt: expect.any(Date) })
    expect(await logActions()).toEqual(['integration.onepassword.sync_target.approve', 'integration.onepassword.sync_target.dismiss'])
  })

  it('同じ組織でも、別の接続のアイテムは変更も削除もできない', async () => {
    const [own] = (await addTargets('pending')) as [string]
    const [foreign] = (await addTargets('pending', 1, otherIntegrationId)) as [string]

    await expect(update([[own, 'approved'], [foreign, 'approved']])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(deleteOnePasswordSyncTarget({ ...base(), targetId: foreign })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(await statuses()).toEqual({ [own]: 'pending', [foreign]: 'pending' })
    expect(await logActions()).toEqual([])
  })

  it('承認できる件数の上限は、接続ごとの承認済みの件数で数える', async () => {
    await addTargets('approved', 1, otherIntegrationId)
    const [approved] = (await addTargets('approved', ONEPASSWORD_SYNC_TARGET_MAX_APPROVED - 1)) as [string]
    const [last, over] = (await addTargets('pending', 2)) as [string, string]

    await update([[last, 'approved']])
    await expect(update([[over, 'approved']])).rejects.toMatchObject({ code: 'APPROVED_LIMIT_EXCEEDED' })
    // 同時に外せば、入れ替えられる
    await update([[approved, 'dismissed'], [over, 'approved']])
    expect(await statuses()).toMatchObject({ [approved]: 'dismissed', [over]: 'approved' })
  })

  it('選んだアイテムだけを削除する', async () => {
    const [removed, kept] = (await addTargets('dismissed', 2)) as [string, string]

    await deleteOnePasswordSyncTarget({ ...base(), targetId: removed })

    expect(await statuses()).toEqual({ [kept]: 'dismissed' })
    expect(await logActions()).toEqual(['integration.onepassword.sync_target.delete'])
  })
})
