import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db } from '../index'
import { identitySubstances } from '../schema/identity-substances'
import { identityLocations } from '../schema/identity-locations'
import { substanceAdmins } from '../schema/substance-admins'
import { locationAdmins } from '../schema/location-admins'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export class AdminServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'ALREADY_ADMIN',
  ) {
    super(message)
    this.name = 'AdminServiceError'
  }
}

export type AddSubstanceAdminParams = {
  substanceId: string
  userId: string
  organizationId: string
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

export type RemoveSubstanceAdminParams = {
  substanceId: string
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

export async function addSubstanceAdmin(params: AddSubstanceAdminParams) {
  const { substanceId, userId, organizationId, actorType, actorId } = params

  const substance = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, substanceId),
      eq(identitySubstances.organizationId, organizationId),
    ),
  })

  if (!substance) {
    throw new AdminServiceError('Substance が見つかりません', 'NOT_FOUND')
  }

  const existing = await db.query.substanceAdmins.findFirst({
    where: and(
      eq(substanceAdmins.substanceId, substanceId),
      eq(substanceAdmins.userId, userId),
    ),
  })

  if (existing) {
    throw new AdminServiceError('このユーザーは既に管理者です', 'ALREADY_ADMIN')
  }

  const adminId = createId()
  const [newAdmin] = await db
    .insert(substanceAdmins)
    .values({
      id: adminId,
      substanceId,
      userId,
    })
    .returning()

  await createAuditLog({
    organizationId,
    actorType,
    actorId,
    action: AUDIT_ACTIONS.SUBSTANCE_ADMIN_ADD,
    resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
    resourceId: substanceId,
    after: { userId },
  })

  return newAdmin!
}

export async function removeSubstanceAdmin(params: RemoveSubstanceAdminParams) {
  const { substanceId, userId, organizationId, actorType, actorId } = params

  const substance = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, substanceId),
      eq(identitySubstances.organizationId, organizationId),
    ),
  })

  if (!substance) {
    throw new AdminServiceError('Substance が見つかりません', 'NOT_FOUND')
  }

  const existing = await db.query.substanceAdmins.findFirst({
    where: and(
      eq(substanceAdmins.substanceId, substanceId),
      eq(substanceAdmins.userId, userId),
    ),
  })

  if (!existing) {
    throw new AdminServiceError('管理者が見つかりません', 'NOT_FOUND')
  }

  await db
    .delete(substanceAdmins)
    .where(
      and(
        eq(substanceAdmins.substanceId, substanceId),
        eq(substanceAdmins.userId, userId),
      ),
    )

  await createAuditLog({
    organizationId,
    actorType,
    actorId,
    action: AUDIT_ACTIONS.SUBSTANCE_ADMIN_REMOVE,
    resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
    resourceId: substanceId,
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
