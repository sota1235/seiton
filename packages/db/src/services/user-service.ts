import { and, eq, isNull, ne, notExists, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { UserRole } from '@seiton/shared'
import { db } from '../index'
import { apiTokens } from '../schema/api-tokens'
import { credentialAdmins } from '../schema/credential-admins'
import { locationAdmins } from '../schema/location-admins'
import { noteAdmins } from '../schema/note-admins'
import { teamMembers } from '../schema/team-members'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import type { HumanActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export class UserServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'SELF_ROLE_CHANGE' | 'SELF_REMOVE' | 'LAST_ADMIN' | 'NOT_ADMIN',
  ) {
    super(message)
    this.name = 'UserServiceError'
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * 管理者を減らす操作の前に呼び、対象のユーザーと、いまの管理者の ID を返す。
 *
 * 管理者の行をロックしてから数える。管理者同士が同時に降格し合っても、後の処理は
 * 先の処理の結果を見て判定するため、管理者が 0 人にならない。
 * 並び順を固定し、同時に実行してもデッドロックしないようにする
 */
async function lockAdminsAndFindTarget(tx: Tx, organizationId: string, targetUserId: string) {
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.organizationId, organizationId), eq(users.role, 'admin'), isNull(users.removedAt)))
    .orderBy(users.id)
    .for('no key update')

  const [target] = await tx
    .select({ role: users.role, email: users.email })
    .from(users)
    .where(and(eq(users.id, targetUserId), eq(users.organizationId, organizationId), isNull(users.removedAt)))
    .for('no key update')
  if (!target) throw new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND')

  return { target, adminIds: admins.map((admin) => admin.id) }
}

/** 在籍中のユーザーをメールアドレスで引く。大文字小文字の違いは無視し、1 人に決まらなければ null */
export async function findActiveUserByEmail(email: string): Promise<{ id: string; organizationId: string } | null> {
  const rows = await db
    .select({ id: users.id, organizationId: users.organizationId })
    .from(users)
    .where(and(eq(sql`lower(${users.email})`, email.toLowerCase()), isNull(users.removedAt)))
    .limit(2)
  return rows.length === 1 ? rows[0]! : null
}

export type UpdateUserRoleParams = {
  targetUserId: string
  organizationId: string
  newRole: UserRole
  /** ロールを変更する本人。自分自身のロールは変更できない */
  actor: HumanActor
}

export async function updateUserRole(params: UpdateUserRoleParams) {
  const { targetUserId, organizationId, newRole, actor } = params

  if (actor.actorId === targetUserId) {
    throw new UserServiceError('自分自身のロールは変更できません', 'SELF_ROLE_CHANGE')
  }

  return db.transaction(async (tx) => {
    const { target: existing, adminIds } = await lockAdminsAndFindTarget(tx, organizationId, targetUserId)
    if (existing.role === 'admin' && newRole !== 'admin' && !adminIds.some((id) => id !== targetUserId)) {
      throw new UserServiceError('組織に最低1人の管理者が必要です', 'LAST_ADMIN')
    }

    const [updated] = await tx
      .update(users)
      .set({
        role: newRole,
        updatedAt: new Date(),
      })
      .where(eq(users.id, targetUserId))
      .returning()

    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.USER_ROLE_UPDATE,
      resourceType: RESOURCE_TYPES.USER,
      resourceId: targetUserId,
      before: { role: existing.role },
      after: { role: newRole },
    }, tx)

    return updated!
  })
}

export type RemoveUserParams = {
  targetUserId: string
  organizationId: string
  /** 外す本人。自分自身は外せない */
  actor: HumanActor
}

/**
 * ユーザーを組織から外す。操作の履歴に名前を残すため、行は消さずに removed_at を入れる。
 *
 * - API トークンを失効し、チームと管理者から外す
 * - この人だけが管理者だった Credential / Location / ノートは、管理者がいなくならないよう操作した人が引き継ぐ
 */
export async function removeUser({ targetUserId, organizationId, actor }: RemoveUserParams): Promise<void> {
  if (actor.actorId === targetUserId) {
    throw new UserServiceError('自分自身を組織から外すことはできません', 'SELF_REMOVE')
  }

  await db.transaction(async (tx) => {
    const { target, adminIds } = await lockAdminsAndFindTarget(tx, organizationId, targetUserId)
    // 操作した人が、同時に外されたり降格されたりしていないかを確かめる。
    // 操作した人が管理者として残るので、管理者が 0 人になることもない
    if (!adminIds.includes(actor.actorId)) {
      throw new UserServiceError('組織から外せるのは管理者だけです', 'NOT_ADMIN')
    }

    const now = new Date()
    await tx.update(users).set({ removedAt: now, updatedAt: now }).where(eq(users.id, targetUserId))
    const revokedTokens = await tx
      .update(apiTokens)
      .set({ revokedAt: now, updatedAt: now })
      .where(and(eq(apiTokens.userId, targetUserId), isNull(apiTokens.revokedAt)))
      .returning({ id: apiTokens.id })
    await tx.delete(teamMembers).where(eq(teamMembers.userId, targetUserId))

    const others = {
      credential: alias(credentialAdmins, 'other_credential_admins'),
      location: alias(locationAdmins, 'other_location_admins'),
      note: alias(noteAdmins, 'other_note_admins'),
    }
    const credentials = await tx
      .update(credentialAdmins)
      .set({ userId: actor.actorId })
      .where(
        and(
          eq(credentialAdmins.userId, targetUserId),
          notExists(
            tx
              .select({ id: others.credential.id })
              .from(others.credential)
              .where(
                and(
                  eq(others.credential.credentialId, credentialAdmins.credentialId),
                  ne(others.credential.userId, targetUserId),
                ),
              ),
          ),
        ),
      )
      .returning({ id: credentialAdmins.id })
    const locations = await tx
      .update(locationAdmins)
      // ラベルから設定された管理者のままにすると、次のスキャンで外れて管理者がいなくなる
      .set({ userId: actor.actorId, source: 'manual' })
      .where(
        and(
          eq(locationAdmins.userId, targetUserId),
          notExists(
            tx
              .select({ id: others.location.id })
              .from(others.location)
              .where(
                and(
                  eq(others.location.locationId, locationAdmins.locationId),
                  ne(others.location.userId, targetUserId),
                ),
              ),
          ),
        ),
      )
      .returning({ id: locationAdmins.id })
    const notes = await tx
      .update(noteAdmins)
      .set({ userId: actor.actorId })
      .where(
        and(
          eq(noteAdmins.userId, targetUserId),
          notExists(
            tx
              .select({ id: others.note.id })
              .from(others.note)
              .where(and(eq(others.note.noteId, noteAdmins.noteId), ne(others.note.userId, targetUserId))),
          ),
        ),
      )
      .returning({ id: noteAdmins.id })
    await tx.delete(credentialAdmins).where(eq(credentialAdmins.userId, targetUserId))
    await tx.delete(locationAdmins).where(eq(locationAdmins.userId, targetUserId))
    await tx.delete(noteAdmins).where(eq(noteAdmins.userId, targetUserId))

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.USER_REMOVE,
        resourceType: RESOURCE_TYPES.USER,
        resourceId: targetUserId,
        before: { email: target.email, role: target.role },
        after: {
          revokedApiTokens: revokedTokens.length,
          takenOver: { credentials: credentials.length, locations: locations.length, notes: notes.length },
        },
      },
      tx,
    )
  })
}
