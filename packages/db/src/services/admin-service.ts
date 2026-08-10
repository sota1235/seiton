import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { credentialAdmins } from '../schema/credential-admins'
import { locationAdmins } from '../schema/location-admins'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { userBelongsToOrg } from './tenant-validation'

export class AdminServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'ALREADY_ADMIN',
  ) {
    super(message)
    this.name = 'AdminServiceError'
  }
}

export type AddCredentialAdminParams = {
  credentialId: string
  userId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type RemoveCredentialAdminParams = {
  credentialId: string
  userId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type AddLocationAdminParams = {
  locationId: string
  userId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type RemoveLocationAdminParams = {
  locationId: string
  userId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export async function addCredentialAdmin(params: AddCredentialAdminParams) {
  const { credentialId, userId, organizationId, actorType, actorId } = params

  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, credentialId),
      eq(identityCredentials.organizationId, organizationId),
    ),
  })

  if (!credential) {
    throw new AdminServiceError('Credential が見つかりません', 'NOT_FOUND')
  }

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
  const [newAdmin] = await db
    .insert(credentialAdmins)
    .values({
      id: adminId,
      credentialId,
      userId,
    })
    .returning()

  await createAuditLog({
    organizationId,
    actorType,
    actorId,
    action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: credentialId,
    after: { userId },
  })

  return newAdmin!
}

export async function removeCredentialAdmin(params: RemoveCredentialAdminParams) {
  const { credentialId, userId, organizationId, actorType, actorId } = params

  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, credentialId),
      eq(identityCredentials.organizationId, organizationId),
    ),
  })

  if (!credential) {
    throw new AdminServiceError('Credential が見つかりません', 'NOT_FOUND')
  }

  const existing = await db.query.credentialAdmins.findFirst({
    where: and(
      eq(credentialAdmins.credentialId, credentialId),
      eq(credentialAdmins.userId, userId),
    ),
  })

  if (!existing) {
    throw new AdminServiceError('管理者が見つかりません', 'NOT_FOUND')
  }

  await db
    .delete(credentialAdmins)
    .where(
      and(
        eq(credentialAdmins.credentialId, credentialId),
        eq(credentialAdmins.userId, userId),
      ),
    )

  await createAuditLog({
    organizationId,
    actorType,
    actorId,
    action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_REMOVE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: credentialId,
    before: { userId },
  })
}

export async function addLocationAdmin(params: AddLocationAdminParams) {
  const { locationId, userId, organizationId, actorType, actorId } = params

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
    ),
  })

  if (!location) {
    throw new AdminServiceError('Location が見つかりません', 'NOT_FOUND')
  }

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
  const [newAdmin] = await db
    .insert(locationAdmins)
    .values({
      id: adminId,
      locationId,
      userId,
    })
    .returning()

  await createAuditLog({
    organizationId,
    actorType,
    actorId,
    action: AUDIT_ACTIONS.LOCATION_ADMIN_ADD,
    resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
    resourceId: locationId,
    after: { userId },
  })

  return newAdmin!
}

export async function removeLocationAdmin(params: RemoveLocationAdminParams) {
  const { locationId, userId, organizationId, actorType, actorId } = params

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
    ),
  })

  if (!location) {
    throw new AdminServiceError('Location が見つかりません', 'NOT_FOUND')
  }

  const existing = await db.query.locationAdmins.findFirst({
    where: and(
      eq(locationAdmins.locationId, locationId),
      eq(locationAdmins.userId, userId),
    ),
  })

  if (!existing) {
    throw new AdminServiceError('管理者が見つかりません', 'NOT_FOUND')
  }

  await db
    .delete(locationAdmins)
    .where(
      and(
        eq(locationAdmins.locationId, locationId),
        eq(locationAdmins.userId, userId),
      ),
    )

  await createAuditLog({
    organizationId,
    actorType,
    actorId,
    action: AUDIT_ACTIONS.LOCATION_ADMIN_REMOVE,
    resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
    resourceId: locationId,
    before: { userId },
  })
}
