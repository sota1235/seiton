import { createId } from '@paralleldrive/cuid2'
import type { db } from './index'
import { auditLogs } from './schema/audit-logs'
import type { ResourceType, AuditAction } from './audit-log-constants'
import { assertValidActor, type Actor } from './actor'

/** トランザクションの中でだけ手に入る実行者。`db` は rollback を持たないため渡せない */
type Transaction = Pick<Parameters<Parameters<typeof db.transaction>[0]>[0], 'insert' | 'rollback'>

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
 * 監査ログを 1 件記録する。actor は書き込み前に検査し、api_token なのにトークン ID が無い
 * （または他の種別にトークン ID が混入している）レコードを残さない。
 *
 * 変更だけが残って履歴に出ないことがないよう、変更と同じトランザクションを必ず渡す
 */
export async function createAuditLog(params: CreateAuditLogParams, tx: Transaction): Promise<void> {
  assertValidActor(params.actor)

  await tx.insert(auditLogs).values({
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
