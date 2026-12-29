import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  auditLogs,
  createIntegration,
  db,
  discardCreatedIntegration,
  disconnectIntegration,
  integrations,
  listIntegrationHistory,
  organizations,
  renameIntegration,
  users,
} from '../index'

describe('接続の変更履歴（実 DB）', () => {
  let org: { organizationId: string; actor: { actorType: 'user'; actorId: string } }

  const setupOrg = async () => {
    const [organizationId, userId] = [createId(), createId()]
    await db.insert(organizations).values({ id: organizationId, name: 'itest' })
    await db.insert(users).values({ id: userId, organizationId, email: `${userId}@example.com`, name: 'itest' })
    return { organizationId, actor: { actorType: 'user', actorId: userId } as const }
  }
  const connect = (displayName: string) => createIntegration({ ...org, type: 'github', displayName, config: {} })
  const list = async (params: { integrationId?: string; page?: number; limit?: number } = {}) => {
    const { logs, totalCount } = await listIntegrationHistory({
      organizationId: org.organizationId, page: 1, limit: 20, ...params,
    })
    return { totalCount, rows: logs.map(({ action, integration }) => [action, integration.name, integration.exists]) }
  }

  beforeEach(async () => {
    org = await setupOrg()
  })

  it('新しい順に返し、接続を指定すればその接続だけに絞る', async () => {
    const first = await connect('one')
    await connect('two')
    await renameIntegration({ ...org, integrationId: first.id, displayName: 'renamed' })

    expect(await list()).toEqual({
      totalCount: 3,
      rows: [
        ['integration.rename', 'renamed', true],
        ['integration.create', 'two', true],
        ['integration.create', 'renamed', true],
      ],
    })
    expect(await list({ integrationId: first.id })).toEqual({
      totalCount: 2,
      rows: [['integration.rename', 'renamed', true], ['integration.create', 'renamed', true]],
    })
  })

  it('行が残っていない接続も、切断や取り消しの記録から名前を補う', async () => {
    const deleted = await connect('deleted')
    await disconnectIntegration({
      ...org, integrationId: deleted.id, deleteAssociatedData: true, deleteCredential: async () => {},
    })
    const cancelled = await connect('cancelled')
    await discardCreatedIntegration({ ...org, integrationId: cancelled.id })
    // 切断を記録する前に削除された接続
    await db.insert(auditLogs).values({
      id: createId(), organizationId: org.organizationId, actorType: 'system',
      action: 'integration.rename', resourceType: 'integration', resourceId: createId(),
    })

    const { rows } = await list()

    expect(rows[0]).toEqual(['integration.rename', null, false])
    expect(rows).toContainEqual(['integration.create', 'cancelled', false])
    expect(rows).toContainEqual(['integration.disconnect', 'deleted', false])
    expect(rows).toContainEqual(['integration.create', 'deleted', false])
  })

  it('ページに分けても、同じ時刻の記録が重複も欠落もしない', async () => {
    const createdAt = new Date()
    const ids = Array.from({ length: 5 }, () => createId())
    await db.insert(auditLogs).values(ids.map((id) => ({
      id, organizationId: org.organizationId, actorType: 'system', createdAt,
      action: 'integration.rename', resourceType: 'integration', resourceId: 'x',
    })))

    const pages = await Promise.all([1, 2, 3].map((page) =>
      listIntegrationHistory({ organizationId: org.organizationId, page, limit: 2 })))

    expect(pages.map(({ logs }) => logs.length)).toEqual([2, 2, 1])
    expect(pages.flatMap(({ logs }) => logs.map(({ id }) => id))).toEqual([...ids].sort().reverse())
  })

  it('ほかの組織の記録も、ほかの組織にある接続の名前も返さない', async () => {
    const own = org
    org = await setupOrg()
    const other = await connect('other')
    org = own
    await db.insert(auditLogs).values([
      { action: 'integration.rename', resourceType: 'integration' },
      // 接続ではない記録
      { action: 'credential.update', resourceType: 'identity_credential' },
    ].map((values) => ({
      ...values, id: createId(), organizationId: org.organizationId, actorType: 'system', resourceId: other.id,
    })))

    expect(await list()).toEqual({ totalCount: 1, rows: [['integration.rename', null, false]] })
    expect(await list({ integrationId: other.id })).toEqual({ totalCount: 1, rows: [['integration.rename', null, false]] })

    // 接続を削除した記録がほかの組織にあっても、名前を借りない
    await db.delete(integrations).where(eq(integrations.id, other.id))
    await db.insert(auditLogs).values({
      id: createId(), organizationId: other.organizationId, actorType: 'system', resourceId: other.id,
      action: 'integration.disconnect', resourceType: 'integration', before: { displayName: 'other' },
    })
    expect((await list()).rows).toEqual([['integration.rename', null, false]])
  })
})
