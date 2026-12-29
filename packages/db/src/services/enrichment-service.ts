import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityLocations } from '../schema/identity-locations'
import { nhiLinks } from '../schema/nhi-links'
import { createAuditLog } from '../audit-log-helper'
import type { NonSystemActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { validateServiceKeyTypeBelongsToOrg } from './service-config-service'
import { insertCredentialInTx, insertCredentialAdminsInTx, resolveAdminUserIds } from './credential-service'
import { teamBelongsToOrg } from './tenant-validation'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type EnrichmentParams = {
  actor: NonSystemActor
  locationId: string
  /**
   * locationId と一緒に紐付ける、同じ識別子の Location。空配列なら locationId だけに紐付ける。
   * 未指定なら、同じ識別子の Location すべてに紐付ける
   */
  additionalLocationIds?: string[] | undefined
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
  /**
   * まだ何も紐付いていない Location だけを対象にする。locationId がすでに紐付いていれば ALREADY_LINKED。
   * DM は何人にも転送でき、回答までに時間もあくため、Slack からの登録で指定する
   */
  onlyUnlinked?: boolean
}

export type EnrichmentResult = {
  credential: { id: string; serviceId: string }
  linkedLocationCount: number
}

export async function performEnrichment(params: EnrichmentParams): Promise<EnrichmentResult> {
  const { locationId, organizationId, enrichment, createdByUserId, enrichmentSource, actor } = params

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

  // 同じ識別子の行から選ぶので、ほかの組織や無関係な Location の ID が渡されても紐付かない
  const selectedIds = params.additionalLocationIds && new Set([locationId, ...params.additionalLocationIds])
  const candidates = selectedIds
    ? sameIdentifierLocations.filter((loc) => selectedIds.has(loc.id))
    : sameIdentifierLocations

  // Credential 作成・リンク・管理者追加をトランザクションで実行
  return db.transaction(async (tx) => {
    const locationsToLink = params.onlyUnlinked
      ? await lockUnlinkedLocations(tx, candidates, locationId)
      : candidates
    const credentialId = createId()

    // Credential 本体の書き込みは直接作成（createCredential）と共通
    const newCredential = await insertCredentialInTx(tx, {
      id: credentialId,
      organizationId,
      values: enrichment,
      enrichedBy: actor.actorId,
      enrichmentSource,
    })

    for (const loc of locationsToLink) {
      await tx.insert(nhiLinks).values({
        id: createId(),
        locationId: loc.id,
        credentialId,
      })
    }

    // 監査ログ
    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: credentialId,
      after: {
        serviceId: enrichment.serviceId,
        keyTypeId: enrichment.keyTypeId,
        linkedLocationCount: locationsToLink.length,
        adminUserIds,
      },
    }, tx)

    await insertCredentialAdminsInTx(tx, {
      organizationId,
      credentialId,
      adminUserIds,
      actor,
    })

    return {
      credential: { id: newCredential.id, serviceId: newCredential.serviceId },
      linkedLocationCount: locationsToLink.length,
    }
  })
}

/** 同時の回答で二重に登録しないよう、行をロックしてから紐付けを確かめる */
async function lockUnlinkedLocations<T extends { id: string }>(tx: Tx, candidates: T[], locationId: string): Promise<T[]> {
  const ids = candidates.map((loc) => loc.id)
  const locked = await tx
    .select({ id: identityLocations.id })
    .from(identityLocations)
    .where(and(inArray(identityLocations.id, ids), isNull(identityLocations.archivedAt)))
    .orderBy(asc(identityLocations.id))
    .for('no key update')
  const available = new Set(locked.map((loc) => loc.id))
  if (!available.has(locationId)) throw new EnrichmentError('Location not found', 'NOT_FOUND')

  const links = await tx
    .select({ locationId: nhiLinks.locationId })
    .from(nhiLinks)
    .where(inArray(nhiLinks.locationId, ids))
  for (const link of links) available.delete(link.locationId)
  if (!available.has(locationId)) throw new EnrichmentError('Already linked', 'ALREADY_LINKED')

  return candidates.filter((loc) => available.has(loc.id))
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
