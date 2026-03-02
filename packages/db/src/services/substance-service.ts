import { and, eq, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identitySubstances } from '../schema/identity-substances'
import { identityLocations } from '../schema/identity-locations'
import { integrations } from '../schema/integrations'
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
    public readonly code: 'NOT_FOUND' | 'ALREADY_LINKED',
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

export type LinkLocationToSubstanceParams = {
  substanceId: string
  locationId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export async function linkLocationToSubstance(params: LinkLocationToSubstanceParams) {
  // Substance が存在し、同一 org に属すこと
  const substance = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, params.substanceId),
      eq(identitySubstances.organizationId, params.organizationId),
    ),
  })
  if (!substance) {
    throw new SubstanceServiceError('Substance not found', 'NOT_FOUND')
  }

  // Location が存在し、同一 org に属し、削除済みでないこと
  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, params.locationId),
      eq(identityLocations.organizationId, params.organizationId),
      isNull(identityLocations.deletedAt),
    ),
  })
  if (!location) {
    throw new SubstanceServiceError('Location not found', 'NOT_FOUND')
  }

  // 同じ組み合わせの nhiLink が既に存在しないこと
  const existingLink = await db.query.nhiLinks.findFirst({
    where: and(
      eq(nhiLinks.substanceId, params.substanceId),
      eq(nhiLinks.locationId, params.locationId),
    ),
  })
  if (existingLink) {
    throw new SubstanceServiceError('Location is already linked to this substance', 'ALREADY_LINKED')
  }

  const linkId = createId()
  await db.insert(nhiLinks).values({
    id: linkId,
    locationId: params.locationId,
    substanceId: params.substanceId,
  })

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.NHI_LINK_CREATE,
    resourceType: RESOURCE_TYPES.NHI_LINK,
    resourceId: linkId,
    after: {
      substanceId: params.substanceId,
      locationId: params.locationId,
    },
  })
}

export type UnlinkLocationFromSubstanceParams = {
  substanceId: string
  locationId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export async function unlinkLocationFromSubstance(params: UnlinkLocationFromSubstanceParams) {
  // Substance が存在し、同一 org に属すこと
  const substance = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, params.substanceId),
      eq(identitySubstances.organizationId, params.organizationId),
    ),
  })
  if (!substance) {
    throw new SubstanceServiceError('Substance not found', 'NOT_FOUND')
  }

  // 該当の nhiLink が存在すること
  const existingLink = await db.query.nhiLinks.findFirst({
    where: and(
      eq(nhiLinks.substanceId, params.substanceId),
      eq(nhiLinks.locationId, params.locationId),
    ),
  })
  if (!existingLink) {
    throw new SubstanceServiceError('Link not found', 'NOT_FOUND')
  }

  await db
    .delete(nhiLinks)
    .where(
      and(
        eq(nhiLinks.substanceId, params.substanceId),
        eq(nhiLinks.locationId, params.locationId),
      ),
    )

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.NHI_LINK_DELETE,
    resourceType: RESOURCE_TYPES.NHI_LINK,
    resourceId: existingLink.id,
    before: {
      substanceId: params.substanceId,
      locationId: params.locationId,
    },
  })
}

export type CreateManualLocationParams = {
  organizationId: string
  identifier: string
  integrationType: string
  note?: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export async function createManualLocation(params: CreateManualLocationParams) {
  // 組織の "manual" インテグレーションを取得 or 作成
  let manualIntegration = await db.query.integrations.findFirst({
    where: and(
      eq(integrations.type, 'manual'),
      eq(integrations.organizationId, params.organizationId),
    ),
  })

  if (!manualIntegration) {
    const integrationId = createId()
    const [created] = await db
      .insert(integrations)
      .values({
        id: integrationId,
        organizationId: params.organizationId,
        type: 'manual',
        status: 'active',
        displayName: 'Manual',
        config: {},
      })
      .returning()
    manualIntegration = created!
  }

  const locationId = createId()
  const [location] = await db
    .insert(identityLocations)
    .values({
      id: locationId,
      organizationId: params.organizationId,
      integrationId: manualIntegration.id,
      integrationType: params.integrationType,
      locationType: 'manual',
      identifier: params.identifier,
      path: '',
      note: params.note ?? null,
    })
    .returning()

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.LOCATION_CREATE,
    resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
    resourceId: locationId,
    after: {
      identifier: params.identifier,
      integrationType: params.integrationType,
    },
  })

  return location!
}
