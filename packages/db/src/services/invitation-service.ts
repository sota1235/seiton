import { and, eq, isNull, sql } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import type { UserRole } from '@seiton/shared'
import { db } from '../index'
import { organizationInvitations } from '../schema/organization-invitations'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import type { HumanActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { isUniqueViolation } from './db-errors'

export class InvitationServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'ALREADY_MEMBER' | 'ALREADY_INVITED' | 'UNAVAILABLE',
  ) {
    super(message)
    this.name = 'InvitationServiceError'
  }
}

export type Invitation = { id: string; email: string; role: UserRole; createdAt: Date }

const INVITATION_FIELDS = {
  id: organizationInvitations.id,
  email: organizationInvitations.email,
  role: organizationInvitations.role,
  createdAt: organizationInvitations.createdAt,
}

export async function listInvitations(organizationId: string): Promise<Invitation[]> {
  return db
    .select(INVITATION_FIELDS)
    .from(organizationInvitations)
    .where(eq(organizationInvitations.organizationId, organizationId))
    .orderBy(organizationInvitations.email)
}

/** どの組織かは伝えずに、招待できないことだけを知らせる */
const unavailable = () =>
  new InvitationServiceError('このメールアドレスは、ほかの組織に参加しているか招待されているため、招待できません', 'UNAVAILABLE')

export type CreateInvitationParams = {
  actor: HumanActor
  organizationId: string
  email: string
  role: UserRole
}

export async function createInvitation(params: CreateInvitationParams): Promise<Invitation> {
  const { actor, organizationId, role } = params
  const email = params.email.toLowerCase()

  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx
        .select({ organizationId: users.organizationId })
        .from(users)
        .where(and(eq(sql`lower(${users.email})`, email), isNull(users.removedAt)))
      if (user?.organizationId === organizationId) {
        throw new InvitationServiceError('このメールアドレスの人は、すでに組織にいます', 'ALREADY_MEMBER')
      }
      if (user) throw unavailable()

      const [existing] = await tx
        .select({ organizationId: organizationInvitations.organizationId })
        .from(organizationInvitations)
        .where(eq(organizationInvitations.email, email))
      if (existing?.organizationId === organizationId) {
        throw new InvitationServiceError(
          'このメールアドレスは招待済みです。ロールを変えるときは、取り消してから招待し直してください',
          'ALREADY_INVITED',
        )
      }
      if (existing) throw unavailable()

      const [created] = await tx
        .insert(organizationInvitations)
        .values({ id: createId(), organizationId, email, role })
        .returning(INVITATION_FIELDS)
      await createAuditLog(
        {
          organizationId,
          actor,
          action: AUDIT_ACTIONS.USER_INVITE,
          resourceType: RESOURCE_TYPES.INVITATION,
          resourceId: created!.id,
          after: { email, role },
        },
        tx,
      )
      return created!
    })
  } catch (err) {
    // 同じメールアドレスを同時に招待した
    if (isUniqueViolation(err)) throw unavailable()
    throw err
  }
}

export type CancelInvitationParams = { actor: HumanActor; organizationId: string; invitationId: string }

export async function cancelInvitation({ actor, organizationId, invitationId }: CancelInvitationParams): Promise<void> {
  await db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(organizationInvitations)
      .where(
        and(eq(organizationInvitations.id, invitationId), eq(organizationInvitations.organizationId, organizationId)),
      )
      .returning(INVITATION_FIELDS)
    if (!deleted) {
      throw new InvitationServiceError('招待が見つかりません。すでに参加したか、取り消されています', 'NOT_FOUND')
    }
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.USER_INVITATION_CANCEL,
        resourceType: RESOURCE_TYPES.INVITATION,
        resourceId: invitationId,
        before: { email: deleted.email, role: deleted.role },
      },
      tx,
    )
  })
}
