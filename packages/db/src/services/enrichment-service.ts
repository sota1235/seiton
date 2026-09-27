import { and, eq, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityLocations } from '../schema/identity-locations'
import { nhiLinks } from '../schema/nhi-links'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { validateServiceKeyTypeBelongsToOrg } from './service-config-service'
import { insertCredentialInTx, insertCredentialAdminsInTx, resolveAdminUserIds } from './credential-service'
import { teamBelongsToOrg } from './tenant-validation'

export type EnrichmentParams = {
  locationId: string
  organizationId: string
  enrichment: {
    serviceId: string
    keyTypeId: string
    name?: string
    purpose?: string
    permissions?: Record<string, unknown> | null
    ownerTeamId?: string
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    rotationPeriodDays?: number
    identifierHint?: string
    configUrl?: string
  }
  /** 管理者に設定するユーザー。未指定の場合は作成者のみが管理者になる */
  adminUserIds?: string[]
  /** 作成者。adminUserIds 未指定時の既定の管理者（Slack 経由でユーザーを特定できない場合は null） */
  createdByUserId: string | null
  enrichmentSource: 'web' | 'slack'
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type EnrichmentResult = {
  credential: { id: string; serviceId: string }
  linkedLocationCount: number
}

export async function performEnrichment(params: EnrichmentParams): Promise<EnrichmentResult> {
  const { locationId, organizationId, enrichment, createdByUserId, enrichmentSource, actorType, actorId } = params

  // 未指定なら作成者を既定の管理者とする（明示的に [] を渡した場合のみ管理者なし）。
  // 他組織のユーザーを指定した場合は CredentialServiceError('INVALID_ADMIN') が投げられる
  const adminUserIds = await resolveAdminUserIds(
    params.adminUserIds,
    createdByUserId,
    organizationId,
  )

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
      isNull(identityLocations.archivedAt),
    ),
  })

  // Credential 作成・リンク・管理者追加をトランザクションで実行
  return db.transaction(async (tx) => {
    const credentialId = createId()

    // Credential 本体の書き込みは直接作成（createCredential）と共通
    const newCredential = await insertCredentialInTx(tx, {
      id: credentialId,
      organizationId,
      values: enrichment,
      enrichedBy: actorId,
      enrichmentSource,
    })

    for (const loc of sameIdentifierLocations) {
      await tx.insert(nhiLinks).values({
        id: createId(),
        locationId: loc.id,
        credentialId,
      })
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
        adminUserIds,
      },
    }, tx)

    await insertCredentialAdminsInTx(tx, {
      organizationId,
      credentialId,
      adminUserIds,
      actorType,
      actorId,
    })

    return {
      credential: { id: newCredential.id, serviceId: newCredential.serviceId },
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
