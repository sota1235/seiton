import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { credentialAdmins } from '../schema/credential-admins'
import { integrations } from '../schema/integrations'
import { locationAdmins } from '../schema/location-admins'
import { createAuditLog } from '../audit-log-helper'
import type { Actor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { userBelongsToOrg } from './tenant-validation'

export class AdminServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'ALREADY_ADMIN' | 'MANAGED_BY_LABEL',
  ) {
    super(message)
    this.name = 'AdminServiceError'
  }
}

async function findOwnedCredential(credentialId: string, organizationId: string) {
  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, credentialId),
      eq(identityCredentials.organizationId, organizationId),
    ),
  })
  if (!credential) {
    throw new AdminServiceError('Credential が見つかりません', 'NOT_FOUND')
  }
  return credential
}

async function findOwnedLocation(locationId: string, organizationId: string) {
  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
    ),
  })
  if (!location) {
    throw new AdminServiceError('Location が見つかりません', 'NOT_FOUND')
  }
  return location
}

export type AddCredentialAdminParams = {
  actor: Actor
  credentialId: string
  userId: string
  organizationId: string
}

export type RemoveCredentialAdminParams = {
  actor: Actor
  credentialId: string
  userId: string
  organizationId: string
}

export type AddLocationAdminParams = {
  actor: Actor
  locationId: string
  userId: string
  organizationId: string
}

export type RemoveLocationAdminParams = {
  actor: Actor
  locationId: string
  userId: string
  organizationId: string
}

export async function addCredentialAdmin(params: AddCredentialAdminParams) {
  const { credentialId, userId, organizationId, actor } = params

  await findOwnedCredential(credentialId, organizationId)

  // 他組織のユーザーを管理者に指定できないようにする
  if (!(await userBelongsToOrg(userId, organizationId))) {
    throw new AdminServiceError('ユーザーが見つかりません', 'NOT_FOUND')
  }

  const existing = await db.query.credentialAdmins.findFirst({
    where: and(
      eq(credentialAdmins.credentialId, credentialId),
      eq(credentialAdmins.userId, userId),
    ),
  })

  if (existing) {
    throw new AdminServiceError('このユーザーは既に管理者です', 'ALREADY_ADMIN')
  }

  const adminId = createId()
  return db.transaction(async (tx) => {
    const [newAdmin] = await tx
      .insert(credentialAdmins)
      .values({
        id: adminId,
        credentialId,
        userId,
      })
      .returning()

    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: credentialId,
      after: { userId },
    }, tx)

    return newAdmin!
  })
}

export async function removeCredentialAdmin(params: RemoveCredentialAdminParams) {
  const { credentialId, userId, organizationId, actor } = params

  await findOwnedCredential(credentialId, organizationId)

  const existing = await db.query.credentialAdmins.findFirst({
    where: and(
      eq(credentialAdmins.credentialId, credentialId),
      eq(credentialAdmins.userId, userId),
    ),
  })

  if (!existing) {
    throw new AdminServiceError('管理者が見つかりません', 'NOT_FOUND')
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(credentialAdmins)
      .where(
        and(
          eq(credentialAdmins.credentialId, credentialId),
          eq(credentialAdmins.userId, userId),
        ),
      )

    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_REMOVE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: credentialId,
      before: { userId },
    }, tx)
  })
}

export async function addLocationAdmin(params: AddLocationAdminParams) {
  const { locationId, userId, organizationId, actor } = params

  await findOwnedLocation(locationId, organizationId)

  // 他組織のユーザーを管理者に指定できないようにする
  if (!(await userBelongsToOrg(userId, organizationId))) {
    throw new AdminServiceError('ユーザーが見つかりません', 'NOT_FOUND')
  }

  const existing = await db.query.locationAdmins.findFirst({
    where: and(
      eq(locationAdmins.locationId, locationId),
      eq(locationAdmins.userId, userId),
    ),
  })

  if (existing) {
    throw new AdminServiceError('このユーザーは既に管理者です', 'ALREADY_ADMIN')
  }

  const adminId = createId()
  return db.transaction(async (tx) => {
    const [newAdmin] = await tx
      .insert(locationAdmins)
      .values({
        id: adminId,
        locationId,
        userId,
      })
      .returning()

    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.LOCATION_ADMIN_ADD,
      resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: locationId,
      after: { userId },
    }, tx)

    return newAdmin!
  })
}

/**
 * ラベルから設定された管理者は、外しても次のスキャンで元に戻る。
 * 切断済みならスキャンは動かないため、ほかの管理者と同じように外せる
 */
async function isAdminManagedByLabel(
  source: string,
  integrationId: string | null,
  organizationId: string,
): Promise<boolean> {
  if (source !== 'label' || integrationId === null) return false
  const integration = await db.query.integrations.findFirst({
    columns: { status: true },
    where: and(eq(integrations.id, integrationId), eq(integrations.organizationId, organizationId)),
  })
  return integration !== undefined && integration.status !== 'disconnected'
}

export async function removeLocationAdmin(params: RemoveLocationAdminParams) {
  const { locationId, userId, organizationId, actor } = params

  const location = await findOwnedLocation(locationId, organizationId)

  const existing = await db.query.locationAdmins.findFirst({
    where: and(
      eq(locationAdmins.locationId, locationId),
      eq(locationAdmins.userId, userId),
    ),
  })

  if (!existing) {
    throw new AdminServiceError('管理者が見つかりません', 'NOT_FOUND')
  }

  if (await isAdminManagedByLabel(existing.source, location.integrationId, organizationId)) {
    throw new AdminServiceError(
      '接続先のラベルから設定された管理者です。外すには、接続先のラベルを変更してからスキャンしてください',
      'MANAGED_BY_LABEL',
    )
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(locationAdmins)
      .where(
        and(
          eq(locationAdmins.locationId, locationId),
          eq(locationAdmins.userId, userId),
        ),
      )

    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.LOCATION_ADMIN_REMOVE,
      resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: locationId,
      before: { userId },
    }, tx)
  })
}
