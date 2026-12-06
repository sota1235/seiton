import { createId } from '@paralleldrive/cuid2'
import { db } from './index'
import { auditLogs } from './schema/audit-logs'
import type { ResourceType, AuditAction } from './audit-log-constants'

type DbExecutor = { insert: typeof db.insert }

/** 監査ログの操作者の種別 */
export type AuditActorType = 'user' | 'system' | 'slack_user'

/**
 * 監査ログに記録する操作者。サービス関数の引数に交差型で含める。
 * 呼び出し経路によって操作者の種別が限られる場合（画面・Slack からのみ等）は型引数で絞る
 */
export type AuditActor<T extends AuditActorType = AuditActorType> = {
  actorType: T
  actorId: string | null
}

export type CreateAuditLogParams = AuditActor & {
  organizationId: string
  action: AuditAction
  resourceType: ResourceType
  resourceId: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
}

export async function createAuditLog(params: CreateAuditLogParams, tx?: DbExecutor): Promise<void> {
  const executor = tx ?? db
  await executor.insert(auditLogs).values({
    id: createId(),
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    before: params.before ?? null,
    after: params.after ?? null,
  })
}
