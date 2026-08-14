import { and, eq, isNull } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { credentialAdmins } from '../schema/credential-admins'
import { locationAdmins } from '../schema/location-admins'
import { nhiLinks } from '../schema/nhi-links'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { validateServiceKeyTypeBelongsToOrg, validateLocationServiceTypeBelongsToOrg } from './service-config-service'
import { isUniqueViolation } from './db-errors'
import { teamBelongsToOrg, usersBelongToOrg } from './tenant-validation'

export type CreateCredentialParams = {
  organizationId: string
  serviceId: string
  keyTypeId: string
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

export type RevokeCredentialParams = {
  credentialId: string
  organizationId: string
  actorType: 'user' | 'slack_user'
  actorId: string | null
}

export class CredentialServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'ALREADY_LINKED' | 'DUPLICATE' | 'INVALID_ADMIN',
  ) {
    super(message)
    this.name = 'CredentialServiceError'
  }
}

/**
 * 作成時に設定する管理者を解決する。
 * 未指定なら作成者を既定の管理者とし、明示指定された場合はそちらを優先する
 * （空配列を渡せば管理者なしで作成できる）。
 */
async function resolveAdminUserIds(
  adminUserIds: string[] | undefined,
  createdByUserId: string,
  organizationId: string,
): Promise<string[]> {
  const ids = [...new Set(adminUserIds ?? [createdByUserId])]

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
  const now = new Date()

  // Credential 本体と管理者は同一トランザクションで登録する（片方だけ残さないため）
  return db.transaction(async (tx) => {
    const [credential] = await tx
      .insert(identityCredentials)
      .values({
        id,
        organizationId: params.organizationId,
        serviceId: params.serviceId,
        keyTypeId: params.keyTypeId,
        purpose: params.purpose ?? null,
        permissions: params.permissions ?? null,
        ownerTeamId: params.ownerTeamId ?? null,
        sensitivityLevel: params.sensitivityLevel ?? 'medium',
        rotationPeriodDays: params.rotationPeriodDays ?? null,
        identifierHint: params.identifierHint ?? null,
        configUrl: params.configUrl ?? null,
        enrichedBy: params.actorId,
        enrichedAt: now,
        enrichmentSource: 'web',
      })
      .returning()

    if (adminUserIds.length > 0) {
      await tx.insert(credentialAdmins).values(
        adminUserIds.map((userId) => ({ id: createId(), credentialId: id, userId })),
      )
    }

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

    return credential!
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

export async function revokeCredential(params: RevokeCredentialParams) {
  const existing = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, params.credentialId),
      eq(identityCredentials.organizationId, params.organizationId),
    ),
  })

  if (!existing) {
    throw new CredentialServiceError('Credential not found', 'NOT_FOUND')
  }

  const now = new Date()

  // status を revoked に更新
  await db
    .update(identityCredentials)
    .set({ status: 'revoked', updatedAt: now })
    .where(eq(identityCredentials.id, params.credentialId))

  // nhiLinks を削除
  await db
    .delete(nhiLinks)
    .where(eq(nhiLinks.credentialId, params.credentialId))

  await createAuditLog({
    organizationId: params.organizationId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: AUDIT_ACTIONS.CREDENTIAL_REVOKE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: params.credentialId,
    before: { status: existing.status },
    after: { status: 'revoked' },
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
      isNull(identityLocations.deletedAt),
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

type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]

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
      isNull(identityLocations.deletedAt),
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
