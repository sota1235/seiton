import { and, eq } from 'drizzle-orm'
import type { UserRole } from '@seiton/shared'
import { db } from '../index'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import type { HumanActor } from '../actor'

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
  /** 操作者。自分自身のロール変更を禁止する判定にもユーザー ID を使う */
  actor: HumanActor
}

export async function updateUserRole(params: UpdateUserRoleParams) {
  const { targetUserId, organizationId, newRole, actor } = params

  if (actor.actorId === targetUserId) {
    throw new UserServiceError('自分自身のロールは変更できません', 'SELF_ROLE_CHANGE')
  }

  const existing = await db.query.users.findFirst({
    where: and(
      eq(users.id, targetUserId),
      eq(users.organizationId, organizationId),
    ),
  })

  if (!existing) {
    throw new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND')
  }

  if (existing.role === 'admin' && newRole !== 'admin') {
    const admins = await db.query.users.findMany({
      where: and(
        eq(users.organizationId, organizationId),
        eq(users.role, 'admin'),
      ),
      columns: { id: true },
    })
    if (admins.length <= 1) {
      throw new UserServiceError(
        '組織に最低1人の管理者が必要です',
        'LAST_ADMIN',
      )
    }
  }

  return db.transaction(async (tx) => {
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
