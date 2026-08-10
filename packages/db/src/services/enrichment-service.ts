import { and, eq, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityLocations } from '../schema/identity-locations'
import { identityCredentials } from '../schema/identity-credentials'
import { nhiLinks } from '../schema/nhi-links'
import { credentialAdmins } from '../schema/credential-admins'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { validateServiceKeyTypeBelongsToOrg } from './credential-config-service'
import { teamBelongsToOrg, userBelongsToOrg } from './tenant-validation'

export type EnrichmentParams = {
  locationId: string
  organizationId: string
  enrichment: {
    serviceId: string
    keyTypeId: string
    purpose?: string
    permissions?: Record<string, unknown> | null
    ownerTeamId?: string
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    rotationPeriodDays?: number
    identifierHint?: string
    configUrl?: string
  }
  adminUserIds?: string[]
  enrichmentSource: 'web' | 'slack'
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type EnrichmentResult = {
  credential: { id: string; serviceId: string }
  linkedLocationCount: number
}

export async function performEnrichment(params: EnrichmentParams): Promise<EnrichmentResult> {
  const { locationId, organizationId, enrichment, adminUserIds, enrichmentSource, actorType, actorId } = params

  // テナント検証: serviceId / keyTypeId が当該組織に属するか確認
  await validateServiceKeyTypeBelongsToOrg(
    organizationId,
    enrichment.serviceId,
    enrichment.keyTypeId,
  )

  // テナント検証: ownerTeamId / adminUserIds が当該組織に属するか確認
  if (enrichment.ownerTeamId && !(await teamBelongsToOrg(enrichment.ownerTeamId, organizationId))) {
    throw new EnrichmentError('Team not found', 'NOT_FOUND')
  }

  for (const adminUserId of adminUserIds ?? []) {
    if (!(await userBelongsToOrg(adminUserId, organizationId))) {
      throw new EnrichmentError('User not found', 'NOT_FOUND')
    }
  }

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
    ),
  })

  if (!location) {
    throw new EnrichmentError('Location not found', 'NOT_FOUND')
  }

  // 同一 identifier の Location を検索（既にリンク済みでも新しい Credential への紐付けを許可）
  const sameIdentifierLocations = await db.query.identityLocations.findMany({
    where: and(
      eq(identityLocations.organizationId, organizationId),
      eq(identityLocations.identifier, location.identifier),
      isNull(identityLocations.deletedAt),
    ),
  })

  // Credential 作成・リンク・管理者追加をトランザクションで実行
  return db.transaction(async (tx) => {
    const now = new Date()
    const credentialId = createId()

    const [newCredential] = await tx
      .insert(identityCredentials)
      .values({
        id: credentialId,
        organizationId,
        serviceId: enrichment.serviceId,
        keyTypeId: enrichment.keyTypeId,
        purpose: enrichment.purpose ?? null,
        permissions: enrichment.permissions ?? null,
        ownerTeamId: enrichment.ownerTeamId ?? null,
        sensitivityLevel: enrichment.sensitivityLevel ?? 'medium',
        rotationPeriodDays: enrichment.rotationPeriodDays ?? null,
        identifierHint: enrichment.identifierHint ?? null,
        configUrl: enrichment.configUrl ?? null,
        enrichedBy: actorId,
        enrichedAt: now,
        enrichmentSource,
      })
      .returning()

    for (const loc of sameIdentifierLocations) {
      await tx.insert(nhiLinks).values({
        id: createId(),
        locationId: loc.id,
        credentialId,
      })
    }

    // 管理者を追加
    if (adminUserIds && adminUserIds.length > 0) {
      for (const adminUserId of adminUserIds) {
        await tx.insert(credentialAdmins).values({
          id: createId(),
          credentialId,
          userId: adminUserId,
        })
      }
    }

    // 監査ログ
    await createAuditLog({
      organizationId,
      actorType,
      actorId,
      action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: credentialId,
      after: {
        serviceId: enrichment.serviceId,
        keyTypeId: enrichment.keyTypeId,
        linkedLocationCount: sameIdentifierLocations.length,
        adminUserIds: adminUserIds ?? [],
      },
    })

    if (adminUserIds && adminUserIds.length > 0) {
      for (const adminUserId of adminUserIds) {
        await createAuditLog({
          organizationId,
          actorType,
          actorId,
          action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
          resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
          resourceId: credentialId,
          after: { userId: adminUserId },
        })
      }
    }

    return {
      credential: { id: newCredential!.id, serviceId: newCredential!.serviceId },
      linkedLocationCount: sameIdentifierLocations.length,
    }
  })
}

export class EnrichmentError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND',
  ) {
    super(message)
    this.name = 'EnrichmentError'
  }
}
