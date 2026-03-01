import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identitySubstances } from '../schema/identity-substances'
import { nhiLinks } from '../schema/nhi-links'
import { risks } from '../schema/risks'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export type CreateSubstanceParams = {
  organizationId: string
  serviceName: string
  keyType: string
  purpose?: string
  permissions?: string
  ownerTeamName?: string
  sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
  rotationPeriodDays?: number
  identifierHint?: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type UpdateSubstanceParams = {
  substanceId: string
  organizationId: string
  updates: {
    serviceName?: string
    keyType?: string
    purpose?: string
    permissions?: string
    ownerTeamName?: string
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    rotationPeriodDays?: number
  }
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type RevokeSubstanceParams = {
  substanceId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export class SubstanceServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND',
  ) {
    super(message)
    this.name = 'SubstanceServiceError'
  }
}

export async function createSubstance(params: CreateSubstanceParams) {
  const id = createId()
  const now = new Date()

  const [substance] = await db
    .insert(identitySubstances)
    .values({
      id,
      organizationId: params.organizationId,
      serviceName: params.serviceName,
      keyType: params.keyType,
      purpose: params.purpose ?? null,
      permissions: params.permissions ?? null,
      ownerTeamName: params.ownerTeamName ?? null,
      sensitivityLevel: params.sensitivityLevel ?? 'medium',
      rotationPeriodDays: params.rotationPeriodDays ?? null,
      identifierHint: params.identifierHint ?? null,
      enrichedBy: params.actorId,
      enrichedAt: now,
      enrichmentSource: 'web',
    })
    .returning()

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.SUBSTANCE_CREATE,
    resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
    resourceId: id,
    after: {
      serviceName: params.serviceName,
      keyType: params.keyType,
    },
  })

  return substance!
}

export async function updateSubstance(params: UpdateSubstanceParams) {
  const existing = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, params.substanceId),
      eq(identitySubstances.organizationId, params.organizationId),
    ),
  })

  if (!existing) {
    throw new SubstanceServiceError('Substance not found', 'NOT_FOUND')
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  const updates: Partial<typeof identitySubstances.$inferInsert> = {
    updatedAt: new Date(),
  }

  for (const [key, value] of Object.entries(params.updates)) {
    if (value !== undefined) {
      const existingValue = existing[key as keyof typeof existing]
      before[key] = existingValue
      after[key] = value
      ;(updates as Record<string, unknown>)[key] = value
    }
  }

  const [updated] = await db
    .update(identitySubstances)
    .set(updates)
    .where(eq(identitySubstances.id, params.substanceId))
    .returning()

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.SUBSTANCE_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
    resourceId: params.substanceId,
    before,
    after,
  })

  return updated!
}

export async function revokeSubstance(params: RevokeSubstanceParams) {
  const existing = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, params.substanceId),
      eq(identitySubstances.organizationId, params.organizationId),
    ),
  })

  if (!existing) {
    throw new SubstanceServiceError('Substance not found', 'NOT_FOUND')
  }

  const now = new Date()

  // status を revoked に更新
  await db
    .update(identitySubstances)
    .set({ status: 'revoked', updatedAt: now })
    .where(eq(identitySubstances.id, params.substanceId))

  // nhiLinks を削除
  await db
    .delete(nhiLinks)
    .where(eq(nhiLinks.substanceId, params.substanceId))

  // open な risks を resolved に更新
  await db
    .update(risks)
    .set({ status: 'resolved', resolvedAt: now, resolvedBy: params.actorId, updatedAt: now })
    .where(
      and(
        eq(risks.substanceId, params.substanceId),
        eq(risks.status, 'open'),
      ),
    )

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.SUBSTANCE_REVOKE,
    resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
    resourceId: params.substanceId,
    before: { status: existing.status },
    after: { status: 'revoked' },
  })
}
