import { and, eq, isNull, ne } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { credentialAdmins } from '../schema/credential-admins'
import { locationAdmins } from '../schema/location-admins'
import { nhiLinks } from '../schema/nhi-links'
import { integrations } from '../schema/integrations'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { validateServiceKeyTypeBelongsToOrg, validateLocationServiceTypeBelongsToOrg } from './service-config-service'
import { assertNotManagedByIntegration } from './managed-inventory-service'
import { isUniqueViolation } from './db-errors'
import { teamBelongsToOrg, usersBelongToOrg } from './tenant-validation'
import { ARCHIVE_BLOCKED_BY_ISSUER_MESSAGE, isArchiveBlockedByIssuer } from '@seiton/shared'

export type CreateCredentialParams = {
  organizationId: string
  serviceId: string
  keyTypeId: string
  /** 一覧で見分けるための任意の表示名 */
  name?: string
  purpose?: string
  permissions?: Record<string, unknown> | null
  ownerTeamId?: string
  sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
  rotationPeriodDays?: number
  identifierHint?: string
  configUrl?: string
  /** 管理者に設定するユーザー。未指定の場合は作成者のみが管理者になる */
  adminUserIds?: string[]
  /** 作成者。adminUserIds 未指定時の既定の管理者 */
  createdByUserId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type UpdateCredentialParams = {
  credentialId: string
  organizationId: string
  updates: {
    serviceId?: string
    keyTypeId?: string
    /** null で名前を消す */
    name?: string | null
    purpose?: string
    permissions?: Record<string, unknown> | null
    ownerTeamId?: string | null
    sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    rotationPeriodDays?: number
    lastRotatedAt?: Date | null
    configUrl?: string | null
  }
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type ArchiveCredentialParams = {
  credentialId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type RestoreCredentialParams = ArchiveCredentialParams

export class CredentialServiceError extends Error {
  constructor(
    message: string,
    // SCANNER_MANAGED: スキャナ由来の Location への手動編集・削除。次回スキャンの
    // upsert で識別子が復元・archived_at がクリアされるため受け付けない
    // INVALID_ADMIN: 作成時に指定された管理者が組織のユーザーとして存在しない
    public readonly code:
      | 'NOT_FOUND'
      | 'ALREADY_LINKED'
      | 'DUPLICATE'
      | 'SCANNER_MANAGED'
      | 'INVALID_ADMIN'
      // 発行元同期対象の Credential が発行元でまだ有効なうちはアーカイブできない
      //（「revoke したことにして忘れる」防止。spec-inventory-lifecycle.md §7）
      | 'ISSUER_STILL_ACTIVE'
      // 復元しようとした Credential がアーカイブ状態でない
      | 'NOT_ARCHIVED'
      // アーカイブ済みの Credential に対する、稼働中を前提とした操作（廃止予定の設定等）
      | 'ARCHIVED',
  ) {
    super(message)
    this.name = 'CredentialServiceError'
  }
}

type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]

/** Credential 本体に書き込む列。作成経路（直接作成 / Enrichment）で共通 */
export type CredentialValues = {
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

/**
 * Credential 本体を INSERT する。
 * 直接作成（createCredential）と Enrichment（performEnrichment）で
 * 列の埋め方がずれないよう、書き込みはこの 1 箇所に集約する
 */
export async function insertCredentialInTx(
  tx: Tx,
  params: {
    id: string
    organizationId: string
    values: CredentialValues
    enrichedBy: string | null
    enrichmentSource: 'web' | 'slack'
  },
) {
  const { id, organizationId, values, enrichedBy, enrichmentSource } = params

  const [credential] = await tx
    .insert(identityCredentials)
    .values({
      id,
      organizationId,
      serviceId: values.serviceId,
      keyTypeId: values.keyTypeId,
      // 空文字は名前なしとして扱う
      name: values.name?.trim() || null,
      purpose: values.purpose ?? null,
      permissions: values.permissions ?? null,
      ownerTeamId: values.ownerTeamId ?? null,
      sensitivityLevel: values.sensitivityLevel ?? 'medium',
      rotationPeriodDays: values.rotationPeriodDays ?? null,
      identifierHint: values.identifierHint ?? null,
      configUrl: values.configUrl ?? null,
      enrichedBy,
      enrichedAt: new Date(),
      enrichmentSource,
    })
    .returning()

  return credential!
}

/**
 * Credential 作成時の管理者を登録し、管理者ごとに監査ログを残す。
 * どの作成経路でも Credential 履歴の見え方が同じになるようにする
 */
export async function insertCredentialAdminsInTx(
  tx: Tx,
  params: {
    organizationId: string
    credentialId: string
    adminUserIds: string[]
    actorType: 'user' | 'system' | 'slack_user'
    actorId: string | null
  },
) {
  const { organizationId, credentialId, adminUserIds, actorType, actorId } = params
  if (adminUserIds.length === 0) return

  await tx.insert(credentialAdmins).values(
    adminUserIds.map((userId) => ({ id: createId(), credentialId, userId })),
  )

  for (const userId of adminUserIds) {
    await createAuditLog({
      organizationId,
      actorType,
      actorId,
      action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: credentialId,
      after: { userId },
    }, tx)
  }
}

/**
 * 作成時に設定する管理者を解決する。
 * 未指定なら作成者を既定の管理者とし、明示指定された場合はそちらを優先する
 * （空配列を渡せば管理者なしで作成できる）。
 *
 * Location / Credential のどの作成経路でも既定値が揃うよう、解決はこの関数に集約する
 */
export async function resolveAdminUserIds(
  adminUserIds: string[] | undefined,
  createdByUserId: string | null,
  organizationId: string,
): Promise<string[]> {
  // createdByUserId が null になるのは Slack からユーザーを特定できない場合のみ
  const ids = [...new Set(adminUserIds ?? (createdByUserId ? [createdByUserId] : []))]

  // 他組織のユーザーを管理者に指定できないようにする
  if (!(await usersBelongToOrg(ids, organizationId))) {
    throw new CredentialServiceError('管理者に指定したユーザーが見つかりません', 'INVALID_ADMIN')
  }

  return ids
}

export async function createCredential(params: CreateCredentialParams) {
  await validateServiceKeyTypeBelongsToOrg(
    params.organizationId,
    params.serviceId,
    params.keyTypeId,
  )

  // 他組織のチームを所有チームに指定できないようにする
  if (params.ownerTeamId && !(await teamBelongsToOrg(params.ownerTeamId, params.organizationId))) {
    throw new CredentialServiceError('Team not found', 'NOT_FOUND')
  }

  const adminUserIds = await resolveAdminUserIds(
    params.adminUserIds,
    params.createdByUserId,
    params.organizationId,
  )

  const id = createId()

  // Credential 本体と管理者は同一トランザクションで登録する（片方だけ残さないため）
  return db.transaction(async (tx) => {
    const credential = await insertCredentialInTx(tx, {
      id,
      organizationId: params.organizationId,
      values: params,
      enrichedBy: params.actorId,
      enrichmentSource: 'web',
    })

    await createAuditLog({
      organizationId: params.organizationId,
      actorType: params.actorType,
      actorId: params.actorId,
      action: AUDIT_ACTIONS.CREDENTIAL_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: id,
      after: {
        serviceId: params.serviceId,
        keyTypeId: params.keyTypeId,
        adminUserIds,
      },
    }, tx)

    await insertCredentialAdminsInTx(tx, {
      organizationId: params.organizationId,
      credentialId: id,
      adminUserIds,
      actorType: params.actorType,
      actorId: params.actorId,
    })

    return credential
  })
}

export async function updateCredential(params: UpdateCredentialParams) {
  const existing = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })

  if (!existing) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  // 管理 Credential の service / keyType は (org, keyType, identifier_hint) による
  // スキャナ・同期処理との重複排除の同一性キーであり、接続中の変更は許可しない
  // （purpose・機密性・ローテ周期等のメタデータ編集は引き続き許可。
  // spec-integration-credential-self-management.md §5.3・§5.7）
  const changesServiceOrKeyType =
    (params.updates.serviceId !== undefined && params.updates.serviceId !== existing.serviceId) ||
    (params.updates.keyTypeId !== undefined && params.updates.keyTypeId !== existing.keyTypeId)
  if (changesServiceOrKeyType) {
    await assertNotManagedByIntegration(
      existing.managedIntegrationId,
      'この Credential のサービス・キータイプを変更',
    )
  }

  // serviceId または keyTypeId が更新される場合、テナント検証を実施
  if (params.updates.serviceId !== undefined || params.updates.keyTypeId !== undefined) {
    await validateServiceKeyTypeBelongsToOrg(
      params.organizationId,
      params.updates.serviceId ?? existing.serviceId,
      params.updates.keyTypeId ?? existing.keyTypeId,
    )
  }

  // ownerTeamId が更新される場合も同様に検証（null クリアは検証不要）
  if (
    params.updates.ownerTeamId &&
    !(await teamBelongsToOrg(params.updates.ownerTeamId, params.organizationId))
  ) {
    throw new CredentialServiceError('Team not found', 'NOT_FOUND')
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  const updates: Partial<typeof identityCredentials.$inferInsert> = {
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
    .update(identityCredentials)
    .set(updates)
    .where(eq(identityCredentials.id, params.credentialId))
    .returning()

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: params.credentialId,
    before,
    after,
  })

  return updated!
}

export async function archiveCredential(params: ArchiveCredentialParams) {
  const existing = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })

  if (!existing) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  // seiton が現に使用中のキーをアーカイブするのは実態と矛盾するため、
  // 接続中はロックする（spec-integration-credential-self-management.md §5.3）
  await assertNotManagedByIntegration(existing.managedIntegrationId, 'この Credential を削除・アーカイブ')

  // 発行元同期対象は、発行元で失効または消失が確認できるまでアーカイブさせない。
  // 台帳から隠した後に実際の失効作業を忘れる事故を防ぐ（spec-inventory-lifecycle.md §7）。
  // 由来のインテグレーションが切断済みなら同期が止まっているため、手動管理と同じく許可する
  if (existing.sourceIntegrationId) {
    const sourceIntegration = await db.query.integrations.findFirst({
      where: eq(integrations.id, existing.sourceIntegrationId),
      columns: { status: true },
    })
    const blocked = isArchiveBlockedByIssuer({
      sourceIntegrationId: existing.sourceIntegrationId,
      sourceIntegrationStatus: sourceIntegration?.status ?? null,
      issuerStatus: existing.issuerStatus ?? null,
      issuerMissingSince: existing.issuerMissingSince ?? null,
    })
    if (blocked) {
      throw new CredentialServiceError(ARCHIVE_BLOCKED_BY_ISSUER_MESSAGE, 'ISSUER_STILL_ACTIVE')
    }
  }

  const now = new Date()

  // status のみ archived に更新する。nhi_links は削除しない —
  // 「失効した鍵がどこに残っているか」の導出（spec-inventory-lifecycle.md §5）に必要。
  // 状態変更と監査ログは同一トランザクションで書く（片方だけ残さない）
  await db.transaction(async (tx) => {
    await tx
      .update(identityCredentials)
      .set({ status: 'archived', updatedAt: now })
      .where(eq(identityCredentials.id, params.credentialId))

    await createAuditLog({
      organizationId: params.organizationId,
      actorType: params.actorType,
      actorId: params.actorId,
      action: AUDIT_ACTIONS.CREDENTIAL_ARCHIVE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: params.credentialId,
      before: { status: existing.status },
      after: { status: 'archived' },
    }, tx)
  })
}

export async function restoreCredential(params: RestoreCredentialParams) {
  const existing = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })

  if (!existing) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  if (existing.status !== 'archived') {
    throw new CredentialServiceError('Credential is not archived', 'NOT_ARCHIVED')
  }

  await db.transaction(async (tx) => {
    await tx
      .update(identityCredentials)
      .set({ status: 'active', updatedAt: new Date() })
      .where(eq(identityCredentials.id, params.credentialId))

    await createAuditLog({
      organizationId: params.organizationId,
      actorType: params.actorType,
      actorId: params.actorId,
      action: AUDIT_ACTIONS.CREDENTIAL_RESTORE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: params.credentialId,
      before: { status: existing.status },
      after: { status: 'active' },
    }, tx)
  })
}

export type SetCredentialPlannedActionParams = {
  credentialId: string
  organizationId: string
  /** null で宣言を取り消す */
  plannedAction: 'revoke' | null
  /**
   * 廃止予定の理由メモ。undefined = 変更しない（宣言済みのまま維持）。
   * plannedAction が null の場合は指定に関わらず削除される（監査ログには残る）
   */
  note?: string | null
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

/**
 * 廃止予定の宣言を設定・解除する（人間専用列。spec-inventory-lifecycle.md §3.2）。
 * 台帳上の予約であり実態と矛盾しないため、発行元同期対象にも設定できる（§7）
 */
export async function setCredentialPlannedAction(params: SetCredentialPlannedActionParams) {
  const existing = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })

  if (!existing) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  // アーカイブ済みに宣言を付けると UI に取り消し導線がなく、復元した瞬間に督促タスクへ出てしまう
  if (params.plannedAction !== null && existing.status !== 'active') {
    throw new CredentialServiceError(
      'アーカイブ済みの Credential には廃止予定を設定できません。先に復元してください',
      'ARCHIVED',
    )
  }

  // 宣言の取り消しではメモも必ず削除する（宣言なしのメモは意味を持たないため）。
  // 監査ログの before に残るので、取り消し後も履歴からは追える
  const nextNote =
    params.plannedAction === null
      ? null
      : params.note !== undefined
        ? params.note
        : (existing.plannedActionNote ?? null)

  await db.transaction(async (tx) => {
    await tx
      .update(identityCredentials)
      .set({ plannedAction: params.plannedAction, plannedActionNote: nextNote, updatedAt: new Date() })
      .where(eq(identityCredentials.id, params.credentialId))

    await createAuditLog({
      organizationId: params.organizationId,
      actorType: params.actorType,
      actorId: params.actorId,
      action: AUDIT_ACTIONS.CREDENTIAL_PLANNED_ACTION_UPDATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: params.credentialId,
      before: { plannedAction: existing.plannedAction, plannedActionNote: existing.plannedActionNote },
      after: { plannedAction: params.plannedAction, plannedActionNote: nextNote },
    }, tx)
  })
}

export type LinkLocationToCredentialParams = {
  credentialId: string
  locationId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export async function linkLocationToCredential(params: LinkLocationToCredentialParams) {
  // Credential が存在し、同一 org に属すこと
  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })
  if (!credential) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  // Location が存在し、同一 org に属し、削除済みでないこと
  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, params.locationId),
      eq(identityLocations.organizationId, params.organizationId),
      isNull(identityLocations.archivedAt),
    ),
  })
  if (!location) {
    throw new CredentialServiceError('Location not found', 'NOT_FOUND')
  }

  // 同じ組み合わせの nhiLink が既に存在しないこと
  const existingLink = await db.query.nhiLinks.findFirst({
    where: and(
      eq(nhiLinks.credentialId, params.credentialId),
      eq(nhiLinks.locationId, params.locationId),
    ),
  })
  if (existingLink) {
    throw new CredentialServiceError('Location is already linked to this credential', 'ALREADY_LINKED')
  }

  const linkId = createId()
  await db.insert(nhiLinks).values({
    id: linkId,
    locationId: params.locationId,
    credentialId: params.credentialId,
  })

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.NHI_LINK_CREATE,
    resourceType: RESOURCE_TYPES.NHI_LINK,
    resourceId: linkId,
    after: {
      credentialId: params.credentialId,
      locationId: params.locationId,
    },
  })
}

export type UnlinkLocationFromCredentialParams = {
  credentialId: string
  locationId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export async function unlinkLocationFromCredential(params: UnlinkLocationFromCredentialParams) {
  // Credential が存在し、同一 org に属すこと
  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })
  if (!credential) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  // 該当の nhiLink が存在すること
  const existingLink = await db.query.nhiLinks.findFirst({
    where: and(
      eq(nhiLinks.credentialId, params.credentialId),
      eq(nhiLinks.locationId, params.locationId),
    ),
  })
  if (!existingLink) {
    throw new CredentialServiceError('Link not found', 'NOT_FOUND')
  }

  // 管理 Location（seiton への格納事実）とのリンクは接続中は解除できない。
  // 他の Location とのリンク解除は通常どおり許可する（§5.3）
  const location = await db.query.identityLocations.findFirst({
    columns: { managedIntegrationId: true },
    where: eq(identityLocations.id, params.locationId),
  })
  if (location) {
    await assertNotManagedByIntegration(location.managedIntegrationId, 'この Location とのリンクを解除')
  }

  await db
    .delete(nhiLinks)
    .where(
      and(
        eq(nhiLinks.credentialId, params.credentialId),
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
      credentialId: params.credentialId,
      locationId: params.locationId,
    },
  })
}

export type CreateManualLocationParams = {
  organizationId: string
  identifier: string
  serviceId: string
  typeId: string
  note?: string
  /** 管理者に設定するユーザー。未指定の場合は作成者のみが管理者になる */
  adminUserIds?: string[]
  /** 作成者。adminUserIds 未指定時の既定の管理者 */
  createdByUserId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

async function validateManualLocationCreatable(params: CreateManualLocationParams) {
  await validateLocationServiceTypeBelongsToOrg(
    params.organizationId,
    params.serviceId,
    params.typeId,
  )

  // 手動 Location の一意性は (organization_id, service_id, identifier) で担保する
  // （soft-delete 済みの行は対象外。部分ユニークインデックスと同じ条件）
  const duplicate = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.organizationId, params.organizationId),
      eq(identityLocations.serviceId, params.serviceId),
      eq(identityLocations.identifier, params.identifier),
      isNull(identityLocations.integrationId),
      isNull(identityLocations.archivedAt),
    ),
  })
  if (duplicate) {
    throw new CredentialServiceError('同じ識別子の location が既に存在します', 'DUPLICATE')
  }
}

async function insertManualLocationInTx(
  tx: Tx,
  params: CreateManualLocationParams,
  adminUserIds: string[],
) {
  const locationId = createId()
  const [location] = await tx
    .insert(identityLocations)
    .values({
      id: locationId,
      organizationId: params.organizationId,
      integrationId: null,
      serviceId: params.serviceId,
      typeId: params.typeId,
      identifier: params.identifier,
      path: '',
      note: params.note ?? null,
    })
    .returning()

  if (adminUserIds.length > 0) {
    await tx.insert(locationAdmins).values(
      adminUserIds.map((userId) => ({ id: createId(), locationId, userId })),
    )
  }

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.LOCATION_CREATE,
    resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
    resourceId: locationId,
    after: {
      identifier: params.identifier,
      serviceId: params.serviceId,
      typeId: params.typeId,
      adminUserIds,
    },
  }, tx)

  return location!
}

export async function createManualLocation(params: CreateManualLocationParams) {
  await validateManualLocationCreatable(params)

  const adminUserIds = await resolveAdminUserIds(
    params.adminUserIds,
    params.createdByUserId,
    params.organizationId,
  )

  try {
    return await db.transaction(async (tx) => insertManualLocationInTx(tx, params, adminUserIds))
  } catch (err) {
    // 重複プリチェックと INSERT の間に同一識別子が作られた場合、部分ユニーク
    // インデックス違反を DUPLICATE として扱う（生の 23505 を 500 にしない）
    if (isUniqueViolation(err)) {
      throw new CredentialServiceError('同じ識別子の location が既に存在します', 'DUPLICATE')
    }
    throw err
  }
}

export type CreateManualLocationForCredentialParams = CreateManualLocationParams & {
  credentialId: string
}

/**
 * 手動 Location の作成と Credential への紐付けを 1 トランザクションで行う。
 * 別々に実行すると紐付け失敗時に孤児 Location が残り、リトライが
 * DUPLICATE で恒久的に失敗するため
 */
export async function createManualLocationForCredential(params: CreateManualLocationForCredentialParams) {
  // Location を作る前に Credential の存在を確認する
  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })
  if (!credential) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  await validateManualLocationCreatable(params)

  const adminUserIds = await resolveAdminUserIds(
    params.adminUserIds,
    params.createdByUserId,
    params.organizationId,
  )

  try {
    return await db.transaction(async (tx) => {
      const location = await insertManualLocationInTx(tx, params, adminUserIds)

      const linkId = createId()
      await tx.insert(nhiLinks).values({
        id: linkId,
        locationId: location.id,
        credentialId: params.credentialId,
      })

      await createAuditLog({
        organizationId: params.organizationId,
        actorType: params.actorType,
        actorId: params.actorId,
        action: AUDIT_ACTIONS.NHI_LINK_CREATE,
        resourceType: RESOURCE_TYPES.NHI_LINK,
        resourceId: linkId,
        after: {
          credentialId: params.credentialId,
          locationId: location.id,
        },
      }, tx)

      return location
    })
  } catch (err) {
    // 重複プリチェックと INSERT の間に同一識別子が作られた場合、部分ユニーク
    // インデックス違反を DUPLICATE として扱う（生の 23505 を 500 にしない）
    if (isUniqueViolation(err)) {
      throw new CredentialServiceError('同じ識別子の location が既に存在します', 'DUPLICATE')
    }
    throw err
  }
}

export type UpdateManualLocationParams = {
  locationId: string
  organizationId: string
  updates: {
    identifier?: string
    serviceId?: string
    typeId?: string
    note?: string | null
  }
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export type DeleteManualLocationParams = {
  locationId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

/**
 * 手動 Location（integration_id IS NULL かつ managed_integration_id IS NULL）のみを取得する。
 * スキャナ由来の Location は次回スキャンの upsert で識別子・archived_at が
 * 元に戻るため、手動での編集・削除の対象外とする。
 * セルフインベントリの管理 Location はインテグレーション切断時に自動解消されるため、
 * 接続中の編集・削除はロックする（spec-integration-credential-self-management.md §5.3）
 */
async function findEditableManualLocation(locationId: string, organizationId: string) {
  const existing = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
      isNull(identityLocations.archivedAt),
    ),
  })

  if (!existing) {
    throw new CredentialServiceError('Location not found', 'NOT_FOUND')
  }
  if (await isOwnedByConnectedScanner(existing.integrationId)) {
    throw new CredentialServiceError(
      'スキャナが検出した Location は編集・削除できません',
      'SCANNER_MANAGED',
    )
  }
  await assertNotManagedByIntegration(existing.managedIntegrationId, 'この Location を編集・削除')

  return existing
}

/**
 * スキャナ由来の Location を接続中のインテグレーションが所有しているか。
 * 切断済み（disconnected）ならスキャナは二度と動かず、手動操作を拒否する理由がなくなる
 * （要対応「切断済み連携由来」がアーカイブを促す前提。spec-inventory-lifecycle.md §7 / §8）。
 * 行が見つからない（不整合）場合は安全側に倒して所有中とみなす
 */
async function isOwnedByConnectedScanner(integrationId: string | null): Promise<boolean> {
  if (integrationId === null) return false
  const integration = await db.query.integrations.findFirst({
    where: eq(integrations.id, integrationId),
    columns: { status: true },
  })
  return integration?.status !== 'disconnected'
}

export async function updateManualLocation(params: UpdateManualLocationParams) {
  const existing = await findEditableManualLocation(params.locationId, params.organizationId)

  const nextServiceId = params.updates.serviceId ?? existing.serviceId
  const nextTypeId = params.updates.typeId ?? existing.typeId
  const nextIdentifier = params.updates.identifier ?? existing.identifier

  if (params.updates.serviceId !== undefined || params.updates.typeId !== undefined) {
    await validateLocationServiceTypeBelongsToOrg(params.organizationId, nextServiceId, nextTypeId)
  }

  // 一意性は作成時と同じ (organization_id, service_id, identifier) で担保する。
  // サービスか識別子が変わるときだけ、自分自身を除いた重複を確認する
  if (nextServiceId !== existing.serviceId || nextIdentifier !== existing.identifier) {
    const duplicate = await db.query.identityLocations.findFirst({
      where: and(
        eq(identityLocations.organizationId, params.organizationId),
        eq(identityLocations.serviceId, nextServiceId),
        eq(identityLocations.identifier, nextIdentifier),
        isNull(identityLocations.integrationId),
        isNull(identityLocations.archivedAt),
        ne(identityLocations.id, params.locationId),
      ),
    })
    if (duplicate) {
      throw new CredentialServiceError('同じ識別子の location が既に存在します', 'DUPLICATE')
    }
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  const updates: Partial<typeof identityLocations.$inferInsert> = {
    updatedAt: new Date(),
  }

  for (const [key, value] of Object.entries(params.updates)) {
    if (value !== undefined) {
      const existingValue = existing[key as keyof typeof existing]
      if (existingValue === value) continue
      before[key] = existingValue
      after[key] = value
      ;(updates as Record<string, unknown>)[key] = value
    }
  }

  // 変更が無ければ updatedAt を進めず、before/after が空の監査ログも残さない
  if (Object.keys(after).length === 0) {
    return existing
  }

  let updated: typeof identityLocations.$inferSelect
  try {
    const [row] = await db
      .update(identityLocations)
      .set(updates)
      // 取得時に組織を検証済みだが、書き込みにもテナント条件を付ける（多層防御）
      .where(and(
        eq(identityLocations.id, params.locationId),
        eq(identityLocations.organizationId, params.organizationId),
      ))
      .returning()
    updated = row!
  } catch (err) {
    // 重複プリチェックと UPDATE の間に同一識別子が作られた場合、部分ユニーク
    // インデックス違反を DUPLICATE として扱う（生の 23505 を 500 にしない）
    if (isUniqueViolation(err)) {
      throw new CredentialServiceError('同じ識別子の location が既に存在します', 'DUPLICATE')
    }
    throw err
  }

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.LOCATION_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
    resourceId: params.locationId,
    before,
    after,
  })

  return updated
}

/**
 * 手動 Location を soft-delete し、Credential との紐付けを解除する。
 * 紐付けを残すと Credential 詳細に削除済み Location が表示され続けるため、
 * 同一トランザクションで nhi_links も削除する
 */
export async function deleteManualLocation(params: DeleteManualLocationParams) {
  const existing = await findEditableManualLocation(params.locationId, params.organizationId)

  const now = new Date()

  await db.transaction(async (tx) => {
    await tx
      .update(identityLocations)
      .set({ archivedAt: now, updatedAt: now })
      // 取得時に組織を検証済みだが、書き込みにもテナント条件を付ける（多層防御）
      .where(and(
        eq(identityLocations.id, params.locationId),
        eq(identityLocations.organizationId, params.organizationId),
      ))

    // nhi_links は削除しない — 「失効した鍵がどこに残っているか」の導出と
    // 復元時の紐付け復帰に必要（spec-inventory-lifecycle.md §5）

    await createAuditLog({
      organizationId: params.organizationId,
      actorType: params.actorType,
      actorId: params.actorId,
      action: AUDIT_ACTIONS.LOCATION_DELETE,
      resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: params.locationId,
      before: {
        identifier: existing.identifier,
        serviceId: existing.serviceId,
        typeId: existing.typeId,
      },
      after: { archivedAt: now },
    }, tx)
  })
}

export type RestoreManualLocationParams = DeleteManualLocationParams

/**
 * アーカイブ済みの手動 Location を復元する（spec-inventory-lifecycle.md §9）。
 * 同一の一意キー（organization + service + identifier）の active 行が既にある場合は
 * 拒否する（部分一意インデックスは archived 行を対象外にしているため、
 * 復元時の衝突はサービス層で検知する）
 */
export async function restoreManualLocation(params: RestoreManualLocationParams) {
  const existing = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, params.locationId),
      eq(identityLocations.organizationId, params.organizationId),
    ),
  })

  if (!existing || existing.archivedAt === null) {
    throw new CredentialServiceError('Location not found', 'NOT_FOUND')
  }

  // 接続中のスキャナが所有する Location は手動復元不可（再検出時に自動復活する）。
  // 切断済みなら復活経路が無いため人間の判断に委ねる
  if (await isOwnedByConnectedScanner(existing.integrationId)) {
    throw new CredentialServiceError(
      'スキャナが検出した Location は手動で復元できません（再検出時に自動で復元されます）',
      'SCANNER_MANAGED',
    )
  }

  // 衝突判定は手動 Location の部分一意インデックス
  // （organization_id, service_id, identifier WHERE integration_id IS NULL AND archived_at IS NULL
  //   AND managed_integration_id IS NULL）と同じ条件にそろえる。
  // 切断済みスキャナ由来の行はこのインデックスの対象外なので衝突しない
  if (existing.integrationId === null) {
    const conflict = await db.query.identityLocations.findFirst({
      columns: { id: true },
      where: and(
        eq(identityLocations.organizationId, params.organizationId),
        eq(identityLocations.serviceId, existing.serviceId),
        eq(identityLocations.identifier, existing.identifier),
        isNull(identityLocations.integrationId),
        isNull(identityLocations.managedIntegrationId),
        isNull(identityLocations.archivedAt),
      ),
    })
    if (conflict) {
      throw new CredentialServiceError(
        '同じ識別子の location が既に存在するため復元できません',
        'DUPLICATE',
      )
    }
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(identityLocations)
        .set({ archivedAt: null, updatedAt: new Date() })
        .where(eq(identityLocations.id, params.locationId))

      await createAuditLog({
        organizationId: params.organizationId,
        actorType: params.actorType,
        actorId: params.actorId,
        action: AUDIT_ACTIONS.LOCATION_RESTORE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        resourceId: params.locationId,
        before: { archivedAt: existing.archivedAt },
        after: { archivedAt: null },
      }, tx)
    })
  } catch (err) {
    // 事前チェックと UPDATE の間に同一識別子が作られた競合は、生の 23505 を 500 にせず DUPLICATE として扱う
    if (isUniqueViolation(err)) {
      throw new CredentialServiceError('同じ識別子の location が既に存在するため復元できません', 'DUPLICATE')
    }
    throw err
  }
}
