import { createId } from '@paralleldrive/cuid2'
import { db } from './index'
import { auditLogs } from './schema/audit-logs'
import type { ResourceType, AuditAction } from './audit-log-constants'
import { assertValidActor, type Actor } from './actor'

type DbExecutor = { insert: typeof db.insert }

export type CreateAuditLogParams = {
  organizationId: string
  actor: Actor
  action: AuditAction
  resourceType: ResourceType
  resourceId: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
}

/**
 * 監査ログを 1 件記録する。audit_logs への INSERT はここに集約する。
 * actor は書き込み前に検査し、api_token なのにトークン ID が無い（または
 * 他の種別にトークン ID が混入している）レコードを残さない
 */
export async function createAuditLog(params: CreateAuditLogParams, tx?: DbExecutor): Promise<void> {
  assertValidActor(params.actor)

  const executor = tx ?? db
  await executor.insert(auditLogs).values({
    id: createId(),
    organizationId: params.organizationId,
    actorType: params.actor.actorType,
    actorId: params.actor.actorId,
    apiTokenId: params.actor.actorType === 'api_token' ? params.actor.apiTokenId : null,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    before: params.before ?? null,
    after: params.after ?? null,
  })
}
