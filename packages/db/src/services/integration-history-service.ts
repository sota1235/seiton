import { and, count, desc, eq, inArray } from 'drizzle-orm'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { db } from '../index'
import { auditLogs, integrations } from '../schema/index'

export type ListIntegrationHistoryParams = {
  organizationId: string
  /** 省略すると、切断・削除した接続も含む組織のすべての接続 */
  integrationId?: string
  page: number
  limit: number
}

/**
 * 接続の変更履歴を新しい順に返す。
 *
 * 関連データも削除して切断した接続は行が残らないため、名前は切断（または作成の取り消し）の記録から補う。
 * その記録もなければ name は null
 */
export async function listIntegrationHistory(params: ListIntegrationHistoryParams) {
  const { organizationId, integrationId, page, limit } = params
  const where = and(
    eq(auditLogs.organizationId, organizationId),
    eq(auditLogs.resourceType, RESOURCE_TYPES.INTEGRATION),
    ...(integrationId ? [eq(auditLogs.resourceId, integrationId)] : []),
  )

  const [[total], logs] = await Promise.all([
    db.select({ value: count() }).from(auditLogs).where(where),
    db
      .select()
      .from(auditLogs)
      .where(where)
      // 同じトランザクションの記録は時刻が等しい。ページをまたいで重複・欠落しないよう id でも並べる
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit)
      .offset((page - 1) * limit),
  ])

  const ids = [...new Set(logs.map(({ resourceId }) => resourceId))]
  const existing = new Map(
    ids.length === 0
      ? []
      : (
          await db
            .select({ id: integrations.id, name: integrations.displayName })
            .from(integrations)
            .where(and(eq(integrations.organizationId, organizationId), inArray(integrations.id, ids)))
        ).map(({ id, name }) => [id, name] as const),
  )
  const deletedNames = await findDeletedIntegrationNames(organizationId, ids.filter((id) => !existing.has(id)))

  return {
    totalCount: total?.value ?? 0,
    logs: logs.map((log) => ({
      ...log,
      integration: {
        id: log.resourceId,
        name: existing.get(log.resourceId) ?? deletedNames.get(log.resourceId) ?? null,
        exists: existing.has(log.resourceId),
      },
    })),
  }
}

async function findDeletedIntegrationNames(organizationId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({ id: auditLogs.resourceId, before: auditLogs.before })
    .from(auditLogs)
    .where(and(
      eq(auditLogs.organizationId, organizationId),
      eq(auditLogs.resourceType, RESOURCE_TYPES.INTEGRATION),
      inArray(auditLogs.resourceId, ids),
      inArray(auditLogs.action, [AUDIT_ACTIONS.INTEGRATION_DISCONNECT, AUDIT_ACTIONS.INTEGRATION_CREATE_CANCEL]),
    ))
  return new Map(
    rows.flatMap(({ id, before }) => {
      const name = (before as { displayName?: unknown } | null)?.displayName
      return typeof name === 'string' ? [[id, name] as const] : []
    }),
  )
}
