import { createId } from '@paralleldrive/cuid2'
import { db } from './index'
import { auditLogs } from './schema/audit-logs'
import type { ResourceType, AuditAction } from './audit-log-constants'

type DbExecutor = { insert: typeof db.insert }

export type CreateAuditLogParams = {
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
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
