import { and, eq, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityLocations } from '../schema/identity-locations'
import { identitySubstances } from '../schema/identity-substances'
import { nhiLinks } from '../schema/nhi-links'
import { inboxItems } from '../schema/inbox-items'
import { substanceAdmins } from '../schema/substance-admins'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export type EnrichmentParams = {
  locationId: string
  organizationId: string
  enrichment: {
    serviceName: string
    keyType: string
    purpose?: string
    permissions?: string
    ownerTeamName?: string
    ownerTeamId?: string
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    rotationPeriodDays?: number
    identifierHint?: string
  }
  adminUserIds?: string[]
  enrichmentSource: 'web' | 'slack'
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type EnrichmentResult = {
  substance: { id: string; serviceName: string }
  linkedLocationCount: number
  resolvedInboxCount: number
}

export async function performEnrichment(params: EnrichmentParams): Promise<EnrichmentResult> {
  const { locationId, organizationId, enrichment, adminUserIds, enrichmentSource, actorType, actorId } = params

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
    ),
    with: {
      nhiLinks: true,
    },
  })

  if (!location) {
    throw new EnrichmentError('Location not found', 'NOT_FOUND')
  }

  if (location.nhiLinks.length > 0) {
    throw new EnrichmentError('この Location は既に Substance に紐付けられています', 'ALREADY_LINKED')
  }

  // 同一 identifier の未リンク Location を検索
  const sameIdentifierLocations = await db.query.identityLocations.findMany({
    where: and(
      eq(identityLocations.organizationId, organizationId),
      eq(identityLocations.identifier, location.identifier),
      isNull(identityLocations.deletedAt),
    ),
    with: {
      nhiLinks: true,
    },
  })

  const unlinkedLocations = sameIdentifierLocations.filter(
    (loc) => loc.nhiLinks.length === 0,
  )

  // Substance 作成・リンク・管理者追加をトランザクションで実行
  return db.transaction(async (tx) => {
    const now = new Date()
    const substanceId = createId()

    const [newSubstance] = await tx
      .insert(identitySubstances)
      .values({
        id: substanceId,
        organizationId,
        serviceName: enrichment.serviceName,
        keyType: enrichment.keyType,
        purpose: enrichment.purpose ?? null,
        permissions: enrichment.permissions ?? null,
        ownerTeamName: enrichment.ownerTeamName ?? null,
        ownerTeamId: enrichment.ownerTeamId ?? null,
        sensitivityLevel: enrichment.sensitivityLevel ?? 'medium',
        rotationPeriodDays: enrichment.rotationPeriodDays ?? null,
        identifierHint: enrichment.identifierHint ?? null,
        enrichedBy: actorId,
        enrichedAt: now,
        enrichmentSource,
      })
      .returning()

    let resolvedInboxCount = 0

    for (const loc of unlinkedLocations) {
      await tx.insert(nhiLinks).values({
        id: createId(),
        locationId: loc.id,
        substanceId,
      })

      // unlinked タイプの inbox_items を resolved に
      const result = await tx
        .update(inboxItems)
        .set({
          status: 'resolved',
          resolvedAt: now,
          resolvedBy: actorId,
          updatedAt: now,
        })
        .where(
          and(
            eq(inboxItems.organizationId, organizationId),
            eq(inboxItems.locationId, loc.id),
            eq(inboxItems.type, 'unlinked'),
            eq(inboxItems.status, 'open'),
          ),
        )
        .returning()

      resolvedInboxCount += result.length
    }

    // 管理者を追加
    if (adminUserIds && adminUserIds.length > 0) {
      for (const adminUserId of adminUserIds) {
        await tx.insert(substanceAdmins).values({
          id: createId(),
          substanceId,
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
      resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
      resourceId: substanceId,
      after: {
        serviceName: enrichment.serviceName,
        keyType: enrichment.keyType,
        linkedLocationCount: unlinkedLocations.length,
        adminUserIds: adminUserIds ?? [],
      },
    })

    if (adminUserIds && adminUserIds.length > 0) {
      for (const adminUserId of adminUserIds) {
        await createAuditLog({
          organizationId,
          actorType,
          actorId,
          action: AUDIT_ACTIONS.SUBSTANCE_ADMIN_ADD,
          resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
          resourceId: substanceId,
          after: { userId: adminUserId },
        })
      }
    }

    return {
      substance: { id: newSubstance!.id, serviceName: newSubstance!.serviceName },
      linkedLocationCount: unlinkedLocations.length,
      resolvedInboxCount,
    }
  })
}

export class EnrichmentError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'ALREADY_LINKED',
  ) {
    super(message)
    this.name = 'EnrichmentError'
  }
}
