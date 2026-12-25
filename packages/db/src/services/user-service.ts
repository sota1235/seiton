import { and, asc, eq } from 'drizzle-orm'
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

/** トランザクション内で users を読み書きするための最小限のインターフェース */
type UserTx = Pick<typeof db, 'select' | 'update' | 'insert' | 'query'>

/**
 * その組織の管理者の行をロックし、ID を返す（トランザクション内で呼ぶ）。
 *
 * 「管理者が 1 人以上残るか」は、必ずこの結果で判定すること。ロックせずに数えると、
 * 2 人の管理者が同時に互いを降格したとき、どちらの確認も「管理者は 2 人いる」で通り、
 * 管理者が 0 人の組織ができる（ロールを変更できる人がいなくなり、画面からは復旧できない）。
 *
 * 行ロック（FOR UPDATE）を取ると、後から来たトランザクションは先の変更が確定するまで待ち、
 * 待った後は最新の行で条件を評価し直した結果（降格済みの行を除いたもの）を受け取る。
 * 互いに逆順でロックを取り合ってデッドロックしないよう、ロックの順序は ID 順に固定する
 */
async function lockAdminIds(tx: UserTx, organizationId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(
      eq(users.organizationId, organizationId),
      eq(users.role, 'admin'),
    ))
    .orderBy(asc(users.id))
    .for('update')
  return rows.map((row) => row.id)
}

export async function updateUserRole(params: UpdateUserRoleParams) {
  const { targetUserId, organizationId, newRole, actorId } = params

  if (actorId === targetUserId) {
    throw new UserServiceError('自分自身のロールは変更できません', 'SELF_ROLE_CHANGE')
  }

  return db.transaction(async (tx) => {
    // 管理者を減らしうる変更では、対象を読む前に管理者の行をロックする。
    // 対象の行を先にロックすると、互いを降格する 2 つのトランザクションが
    // 相手の持つ行を待ち合ってデッドロックする
    const lockedAdminIds = newRole === 'admin' ? null : await lockAdminIds(tx, organizationId)

    const existing = await tx.query.users.findFirst({
      where: and(
        eq(users.id, targetUserId),
        eq(users.organizationId, organizationId),
      ),
    })

    if (!existing) {
      throw new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND')
    }

    // ロックした結果で判定する（existing.role はロックの外で変わりうる）
    if (lockedAdminIds?.includes(targetUserId) && lockedAdminIds.length <= 1) {
      throw new UserServiceError(
        '組織に最低1人の管理者が必要です',
        'LAST_ADMIN',
      )
    }

    const [updated] = await tx
      .update(users)
      .set({
        role: newRole,
        updatedAt: new Date(),
      })
      .where(and(
        eq(users.id, targetUserId),
        eq(users.organizationId, organizationId),
      ))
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
