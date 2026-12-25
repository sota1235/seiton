import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { hasPermission } from '@seiton/shared'
import type { Action, UserRole } from '@seiton/shared'
import { db } from '../index'
import { organizations } from '../schema/organizations'
import { users } from '../schema/users'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export class UserServiceError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'SELF_ROLE_CHANGE' | 'SELF_DEACTIVATE' | 'FORBIDDEN',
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
 * その組織のユーザーの管理操作（ロールの変更・無効化・有効化）を、1 つずつ実行させる。
 * 管理操作は、トランザクションの最初に必ずこれを呼ぶ。
 *
 * 組織の行をロックするので、同じ組織の管理操作は、先の操作が確定するまでここで待つ。
 * 待った後に読む行には先の操作の結果が反映されているため、後に続く確認
 * （assertActorCanManageUsers）は必ず最新の状態で判定される。
 *
 * FOR NO KEY UPDATE は外部キーの検査（FOR KEY SHARE）と競合しない。この組織に行を追加する
 * 他の処理（スキャン結果の保存・監査ログの記録など）を待たせることはない
 */
async function lockUserManagement(tx: UserTx, organizationId: string): Promise<void> {
  await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .for('no key update')
}

async function findUserInOrganization(tx: UserTx, organizationId: string, userId: string) {
  return tx.query.users.findFirst({
    where: and(
      eq(users.id, userId),
      eq(users.organizationId, organizationId),
    ),
  })
}

/**
 * 操作者が、いまもその操作を行える有効なユーザーであることを確かめる。
 * lockUserManagement でロックを取った後に呼ぶこと。
 *
 * この確認には 2 つの役割がある。
 *
 * 1. 権限を失った管理者の、処理中のリクエストを通さない。
 *    API 層の権限チェックはリクエストの開始時に行われるため、その直後に降格・無効化された
 *    管理者の操作が通ってしまう（不正を疑って無効化した管理者が、同時に他の管理者を
 *    無効化し返す、など）。
 * 2. ユーザーを管理できる人を 0 人にしない。
 *    管理操作は 1 つずつ実行されるので、この確認を通った操作者は、操作が確定するまで
 *    誰にも降格・無効化されない。自分自身への降格・無効化は呼び出し側で先に拒否している
 *    ため、どの操作の後にも、少なくとも操作者自身が権限を持ったまま残る。
 *    ロックせずに確かめると、2 人の管理者が同時に互いを降格（または無効化）したときに
 *    両方が通り、管理者が 0 人の組織ができる（画面からは復旧できない）。
 *
 * そのため、自分自身を対象にできる操作を追加する場合は、操作の後にも管理できる人が
 * 残るかを別に確かめること
 */
async function assertActorCanManageUsers(
  tx: UserTx,
  organizationId: string,
  actorId: string,
  action: Action,
): Promise<void> {
  const actor = await findUserInOrganization(tx, organizationId, actorId)
  if (!actor || actor.deactivatedAt || !hasPermission(actor.role, 'user', action)) {
    throw new UserServiceError('この操作を行う権限がありません', 'FORBIDDEN')
  }
}

export async function updateUserRole(params: UpdateUserRoleParams) {
  const { targetUserId, organizationId, newRole, actorId } = params

  // 「ユーザーを管理できる人を 0 人にしない」保証の一部（assertActorCanManageUsers を参照）
  if (actorId === targetUserId) {
    throw new UserServiceError('自分自身のロールは変更できません', 'SELF_ROLE_CHANGE')
  }

  return db.transaction(async (tx) => {
    await lockUserManagement(tx, organizationId)
    await assertActorCanManageUsers(tx, organizationId, actorId, 'manage_roles')

    const existing = await findUserInOrganization(tx, organizationId, targetUserId)
    if (!existing) {
      throw new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND')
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

export type SetUserActiveParams = {
  targetUserId: string
  organizationId: string
  actorId: string
}

/**
 * ユーザーを無効化する。
 *
 * 無効化されたユーザーはサインインできず、サインイン中のセッションも次のアクセスから
 * 使えなくなる（判定は web の認証層が行う）。行は削除しないため、監査ログや
 * Credential の管理者などの参照はそのまま残り、有効化すれば再びサインインできる。
 * ただし無効化より前のセッションは、有効化しても使えるようにならない（session_version）。
 * すでに無効なユーザーに対しては何もしない（監査ログも残さない）
 */
export async function deactivateUser(params: SetUserActiveParams) {
  const { targetUserId, organizationId, actorId } = params

  // 「ユーザーを管理できる人を 0 人にしない」保証の一部（assertActorCanManageUsers を参照）
  if (actorId === targetUserId) {
    throw new UserServiceError('自分自身は無効化できません', 'SELF_DEACTIVATE')
  }

  return db.transaction(async (tx) => {
    await lockUserManagement(tx, organizationId)
    await assertActorCanManageUsers(tx, organizationId, actorId, 'deactivate')

    const existing = await findUserInOrganization(tx, organizationId, targetUserId)
    if (!existing) {
      throw new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND')
    }
    if (existing.deactivatedAt) return existing

    const now = new Date()
    const [updated] = await tx
      .update(users)
      .set({
        deactivatedAt: now,
        // これより前に発行したセッションを無効にする（有効化しても使えるようにならない）。
        // 管理操作は 1 つずつ実行されるため、読んでから書くまでに値は変わらない
        sessionVersion: existing.sessionVersion + 1,
        updatedAt: now,
      })
      .where(and(
        eq(users.id, targetUserId),
        eq(users.organizationId, organizationId),
        // 同時に無効化された場合に、時刻の上書きと監査ログの二重記録をしない
        isNull(users.deactivatedAt),
      ))
      .returning()
    if (!updated) return (await findUserInOrganization(tx, organizationId, targetUserId)) ?? existing

    await createAuditLog({
      organizationId,
      actorType: 'user',
      actorId,
      action: AUDIT_ACTIONS.USER_DEACTIVATE,
      resourceType: RESOURCE_TYPES.USER,
      resourceId: targetUserId,
      before: { deactivatedAt: null },
      after: { deactivatedAt: now.toISOString() },
    }, tx)

    return updated
  })
}

/**
 * 無効化したユーザーを有効に戻す。ロールや所属チームは無効化の前のまま。
 * すでに有効なユーザーに対しては何もしない（監査ログも残さない）
 */
export async function reactivateUser(params: SetUserActiveParams) {
  const { targetUserId, organizationId, actorId } = params

  return db.transaction(async (tx) => {
    await lockUserManagement(tx, organizationId)
    await assertActorCanManageUsers(tx, organizationId, actorId, 'deactivate')

    const existing = await findUserInOrganization(tx, organizationId, targetUserId)
    if (!existing) {
      throw new UserServiceError('ユーザーが見つかりません', 'NOT_FOUND')
    }
    if (!existing.deactivatedAt) return existing

    const [updated] = await tx
      .update(users)
      .set({ deactivatedAt: null, updatedAt: new Date() })
      .where(and(
        eq(users.id, targetUserId),
        eq(users.organizationId, organizationId),
        isNotNull(users.deactivatedAt),
      ))
      .returning()
    if (!updated) return (await findUserInOrganization(tx, organizationId, targetUserId)) ?? existing

    await createAuditLog({
      organizationId,
      actorType: 'user',
      actorId,
      action: AUDIT_ACTIONS.USER_REACTIVATE,
      resourceType: RESOURCE_TYPES.USER,
      resourceId: targetUserId,
      before: { deactivatedAt: existing.deactivatedAt.toISOString() },
      after: { deactivatedAt: null },
    }, tx)

    return updated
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
      // 無効化されたユーザーは seiton の利用者として扱わない（操作者・既定の管理者にしない）
      isNull(users.deactivatedAt),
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
        // 無効化されたユーザーには対応付けない
        isNull(users.deactivatedAt),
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
