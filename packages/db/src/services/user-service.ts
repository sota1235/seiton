import { and, eq } from 'drizzle-orm'
import type { UserRole } from '@seiton/shared'
import { db } from '../index'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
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
  actorId: string
}

export async function updateUserRole(params: UpdateUserRoleParams) {
  const { targetUserId, organizationId, newRole, actorId } = params

  if (actorId === targetUserId) {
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
      actorType: 'user',
      actorId,
      action: AUDIT_ACTIONS.USER_ROLE_UPDATE,
      resourceType: RESOURCE_TYPES.USER,
      resourceId: targetUserId,
      before: { role: existing.role },
      after: { role: newRole },
    }, tx)

    return updated!
  })
}

/**
 * Slack のユーザー ID が対応付いている、その組織のユーザーを返す（いなければ null）。
 * 他組織のユーザーを操作者として記録しないよう、必ず organizationId で絞る
 */
export async function findUserBySlackUserId(
  organizationId: string,
  slackUserId: string,
): Promise<{ id: string } | null> {
  const user = await db.query.users.findFirst({
    where: and(
      eq(users.slackUserId, slackUserId),
      eq(users.organizationId, organizationId),
    ),
    columns: { id: true },
  })
  return user ?? null
}

export type LinkSlackUserByEmailParams = {
  organizationId: string
  /** Slack 側で確認済みのメールアドレス */
  email: string
  slackUserId: string
}

/**
 * メールアドレスが一致するその組織のユーザーに、Slack のユーザー ID を対応付ける。
 *
 * 一致するユーザーがいなければ何も書き込まず null を返す（Slack には参加しているが
 * seiton にはサインインしたことがない人）。検索は organizationId で絞るため、
 * 他組織のユーザーにはメールアドレスが一致しても対応付かない。
 */
export async function linkSlackUserByEmail(
  params: LinkSlackUserByEmailParams,
): Promise<{ id: string } | null> {
  const { organizationId, slackUserId } = params
  const email = params.email.trim().toLowerCase()
  if (!email) return null

  return db.transaction(async (tx) => {
    const user = await tx.query.users.findFirst({
      where: and(
        eq(users.email, email),
        eq(users.organizationId, organizationId),
      ),
      columns: { id: true, slackUserId: true },
    })

    if (!user) return null
    if (user.slackUserId === slackUserId) return { id: user.id }

    await tx
      .update(users)
      .set({ slackUserId, updatedAt: new Date() })
      .where(and(eq(users.id, user.id), eq(users.organizationId, organizationId)))

    // 人の操作ではなく、Slack のプロフィールに基づいてシステムが対応付ける
    await createAuditLog({
      organizationId,
      actorType: 'system',
      actorId: null,
      action: AUDIT_ACTIONS.USER_SLACK_LINK,
      resourceType: RESOURCE_TYPES.USER,
      resourceId: user.id,
      before: { slackUserId: user.slackUserId },
      after: { slackUserId },
    }, tx)

    return { id: user.id }
  })
}
