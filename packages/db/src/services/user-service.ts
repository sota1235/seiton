import { and, eq } from 'drizzle-orm'
import type { UserRole } from '@seiton/shared'
import { db } from '../index'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import type { HumanActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export class UserServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'SELF_ROLE_CHANGE' | 'LAST_ADMIN',
  ) {
    super(message)
    this.name = 'UserServiceError'
  }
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
    // 管理者の行をロックしてから数える。管理者同士が同時に降格し合っても、後の処理は
    // 先の処理の結果を見て判定するため、管理者が 0 人にならない。
    // 並び順を固定し、同時に実行してもデッドロックしないようにする
    const admins = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.organizationId, organizationId), eq(users.role, 'admin')))
      .orderBy(users.id)
      .for('no key update')

    const [existing] = await tx
      .select({ role: users.role })
      .from(users)
      .where(and(eq(users.id, targetUserId), eq(users.organizationId, organizationId)))
      .for('no key update')

    if (!existing) {
      throw new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND')
    }

    if (
      existing.role === 'admin' &&
      newRole !== 'admin' &&
      !admins.some((admin) => admin.id !== targetUserId)
    ) {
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
