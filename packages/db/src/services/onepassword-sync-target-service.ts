import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../index'
import { integrations } from '../schema/integrations'
import { onepasswordSyncTargets } from '../schema/onepassword-sync-targets'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import type { AuditAction } from '../audit-log-constants'

/**
 * 1Password の同期対象（onepassword_sync_targets）のサービス層
 * （spec-integration-1password.md §4.4 / §9）。
 *
 * タグ = 発見のシグナル、承認 = 台帳への確定。台帳への反映は必ずこの層の
 * 監査可能な操作（承認・却下・再検討・削除）を通る。候補行の作成・検出時刻の
 * 更新はスキャナがスキャンのトランザクション内で行う。
 */

export const ONEPASSWORD_SYNC_TARGET_STATUSES = ['pending', 'approved', 'dismissed'] as const
export type OnePasswordSyncTargetStatus = (typeof ONEPASSWORD_SYNC_TARGET_STATUSES)[number]

/** 1 インテグレーションあたりの行数上限（候補・承認・却下の合計） */
export const ONEPASSWORD_SYNC_TARGET_MAX_ROWS = 2000
/** うち承認済み（= Location 同期対象）の上限 */
export const ONEPASSWORD_SYNC_TARGET_MAX_APPROVED = 1000

/** 許可される状態遷移（§4.4 の図）。それ以外は INVALID_TRANSITION */
const ALLOWED_TRANSITIONS: Record<OnePasswordSyncTargetStatus, OnePasswordSyncTargetStatus[]> = {
  pending: ['approved', 'dismissed'],
  approved: ['dismissed'],
  dismissed: ['pending'],
}

/** 遷移先から監査アクションを引く（許可される遷移では遷移先だけでアクションが決まる） */
function auditActionForTransition(to: OnePasswordSyncTargetStatus): AuditAction {
  if (to === 'approved') return AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_APPROVE
  if (to === 'dismissed') return AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_DISMISS
  // dismissed → pending（再検討）のみが残る
  return AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_RESTORE
}

export class OnePasswordSyncTargetError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'NOT_FOUND'
      | 'INVALID_TRANSITION'
      | 'APPROVED_LIMIT_EXCEEDED'
      | 'APPROVED_NOT_DELETABLE',
  ) {
    super(message)
    this.name = 'OnePasswordSyncTargetError'
  }
}

type ActorParams = {
  actorType: 'user' | 'system' | 'slack_user'
  actorId: string | null
}

async function findOwnedOnePasswordIntegration(integrationId: string, organizationId: string) {
  const integration = await db.query.integrations.findFirst({
    columns: { id: true, type: true },
    where: and(
      eq(integrations.id, integrationId),
      eq(integrations.organizationId, organizationId),
    ),
  })
  if (!integration || integration.type !== 'onepassword') {
    throw new OnePasswordSyncTargetError('インテグレーションが見つかりません', 'NOT_FOUND')
  }
  return integration
}

/** 同期対象の一覧（全状態）。表示順は Vault 名 → アイテム名 */
export async function listOnePasswordSyncTargets(params: {
  integrationId: string
  organizationId: string
}) {
  await findOwnedOnePasswordIntegration(params.integrationId, params.organizationId)

  return db.query.onepasswordSyncTargets.findMany({
    where: and(
      eq(onepasswordSyncTargets.organizationId, params.organizationId),
      eq(onepasswordSyncTargets.integrationId, params.integrationId),
    ),
    orderBy: (t, { asc }) => [asc(t.vaultName), asc(t.itemTitle)],
  })
}

export type UpdateOnePasswordSyncTargetStatusesParams = {
  integrationId: string
  organizationId: string
  updates: { id: string; status: OnePasswordSyncTargetStatus }[]
} & ActorParams

/**
 * 状態遷移の一括適用。許可されない遷移が 1 つでも含まれる場合は全体を失敗させる
 * （部分適用すると UI の表示と実状態がズレるため）。
 * 承認は approvedByUserId / approvedAt を記録し、上限（§5.4）を超える場合は拒否する。
 */
export async function updateOnePasswordSyncTargetStatuses(
  params: UpdateOnePasswordSyncTargetStatusesParams,
) {
  const { integrationId, organizationId, actorType, actorId } = params
  // 同一 id の重複エントリは「最後に指定された状態」を採用する。重複を残したまま
  // 処理すると、各エントリが更新前のスナップショットで検証され、承認上限の増減
  // （approvedDelta）が二重計上されて上限のバイパス・誤検知や、実際には片方しか
  // 効いていない遷移の監査ログが残ってしまう
  const updates = [...new Map(params.updates.map((u) => [u.id, u])).values()]
  if (updates.length === 0) return []

  await findOwnedOnePasswordIntegration(integrationId, organizationId)

  return db.transaction(async (tx) => {
    const rows = await tx.query.onepasswordSyncTargets.findMany({
      where: and(
        eq(onepasswordSyncTargets.organizationId, organizationId),
        eq(onepasswordSyncTargets.integrationId, integrationId),
        inArray(
          onepasswordSyncTargets.id,
          updates.map((u) => u.id),
        ),
      ),
    })
    const rowById = new Map(rows.map((row) => [row.id, row]))

    // 検証を先に全件通す（部分適用を避ける）
    const applied: {
      row: (typeof rows)[number]
      from: OnePasswordSyncTargetStatus
      to: OnePasswordSyncTargetStatus
    }[] = []
    for (const update of updates) {
      const row = rowById.get(update.id)
      if (!row) {
        throw new OnePasswordSyncTargetError('同期対象が見つかりません', 'NOT_FOUND')
      }
      const from = row.status as OnePasswordSyncTargetStatus
      if (from === update.status) continue // 冪等: 同じ状態への変更は無視する
      if (!ALLOWED_TRANSITIONS[from]?.includes(update.status)) {
        throw new OnePasswordSyncTargetError(
          `この状態変更（${from} → ${update.status}）は許可されていません`,
          'INVALID_TRANSITION',
        )
      }
      applied.push({ row, from, to: update.status })
    }
    if (applied.length === 0) return []

    // 承認済み上限の検証（今回の遷移適用後の件数で判定する）。
    // NOTE: check-then-write のため、同時リクエストが両方通過して上限を僅かに
    // 超えることはあり得る。上限はレート・UI 実用性のためのガードレールであり
    // 厳密な不変条件ではないので、行ロックによる直列化は行わない
    const approvedCount = await tx.$count(
      onepasswordSyncTargets,
      and(
        eq(onepasswordSyncTargets.organizationId, organizationId),
        eq(onepasswordSyncTargets.integrationId, integrationId),
        eq(onepasswordSyncTargets.status, 'approved'),
      ),
    )
    const approvedDelta =
      applied.filter((a) => a.to === 'approved').length -
      applied.filter((a) => a.from === 'approved').length
    if (approvedCount + approvedDelta > ONEPASSWORD_SYNC_TARGET_MAX_APPROVED) {
      throw new OnePasswordSyncTargetError(
        `同期中にできるアイテムは ${ONEPASSWORD_SYNC_TARGET_MAX_APPROVED} 件までです`,
        'APPROVED_LIMIT_EXCEEDED',
      )
    }

    // 更新は遷移先ごとにまとめて発行する（SET 句は遷移先だけで決まるため最大 3 文）
    const now = new Date()
    const idsByStatus = new Map<OnePasswordSyncTargetStatus, string[]>()
    for (const { row, to } of applied) {
      const ids = idsByStatus.get(to) ?? []
      ids.push(row.id)
      idsByStatus.set(to, ids)
    }
    for (const [to, ids] of idsByStatus) {
      await tx
        .update(onepasswordSyncTargets)
        .set({
          status: to,
          // 承認の記録は履歴として残す（却下・再検討でクリアしない）
          ...(to === 'approved' && actorType === 'user'
            ? { approvedByUserId: actorId, approvedAt: now }
            : to === 'approved'
              ? { approvedAt: now }
              : {}),
          updatedAt: now,
        })
        .where(inArray(onepasswordSyncTargets.id, ids))
    }

    // 監査ログは遷移種別ごとに 1 行へまとめる（値の一覧は after 側に記録）
    const byAction = new Map<AuditAction, typeof applied>()
    for (const entry of applied) {
      const action = auditActionForTransition(entry.to)
      const list = byAction.get(action) ?? []
      list.push(entry)
      byAction.set(action, list)
    }
    for (const [action, entries] of byAction) {
      await createAuditLog(
        {
          organizationId,
          actorType,
          actorId,
          action,
          resourceType: RESOURCE_TYPES.INTEGRATION,
          resourceId: integrationId,
          before: {
            targets: entries.map((e) => ({ id: e.row.id, status: e.from })),
          },
          after: {
            count: entries.length,
            targets: entries.map((e) => ({
              id: e.row.id,
              status: e.to,
              vaultName: e.row.vaultName,
              itemTitle: e.row.itemTitle,
            })),
          },
        },
        tx,
      )
    }

    // previousStatus は呼び出し元が「Location に影響する変更か」（承認 / 承認済みの解除）を
    // 判定するために返す（保存時の自動スキャン投入の要否判定に使う）
    return applied.map((a) => ({ id: a.row.id, status: a.to, previousStatus: a.from }))
  })
}

/**
 * 状態遷移の適用結果が identity_locations に影響するか。
 * 承認（→ Location 作成）と、承認済みからの同期解除（→ soft-delete）が該当する。
 * 保存時に自動スキャンを投入するかの判定に使う（spec-integration-1password.md §7）
 */
export function onepasswordSyncTargetChangesAffectLocations(
  applied: { status: OnePasswordSyncTargetStatus; previousStatus: OnePasswordSyncTargetStatus }[],
): boolean {
  return applied.some(
    (a) => a.status === 'approved' || (a.status === 'dismissed' && a.previousStatus === 'approved'),
  )
}

export type DeleteOnePasswordSyncTargetParams = {
  integrationId: string
  organizationId: string
  targetId: string
} & ActorParams

/**
 * 未検出行などの整理用の行削除。
 * approved の行は Location の同期対象そのものなので直接削除できない
 * （先に同期解除 = dismissed への遷移を要求する）。
 */
export async function deleteOnePasswordSyncTarget(params: DeleteOnePasswordSyncTargetParams) {
  const { integrationId, organizationId, targetId, actorType, actorId } = params

  await findOwnedOnePasswordIntegration(integrationId, organizationId)

  return db.transaction(async (tx) => {
    const row = await tx.query.onepasswordSyncTargets.findFirst({
      where: and(
        eq(onepasswordSyncTargets.organizationId, organizationId),
        eq(onepasswordSyncTargets.integrationId, integrationId),
        eq(onepasswordSyncTargets.id, targetId),
      ),
    })
    if (!row) {
      throw new OnePasswordSyncTargetError('同期対象が見つかりません', 'NOT_FOUND')
    }
    if (row.status === 'approved') {
      throw new OnePasswordSyncTargetError(
        '同期中のアイテムは削除できません。先に同期を解除してください',
        'APPROVED_NOT_DELETABLE',
      )
    }

    await tx.delete(onepasswordSyncTargets).where(eq(onepasswordSyncTargets.id, row.id))

    await createAuditLog(
      {
        organizationId,
        actorType,
        actorId,
        action: AUDIT_ACTIONS.ONEPASSWORD_SYNC_TARGET_DELETE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: {
          targets: [
            { id: row.id, status: row.status, vaultName: row.vaultName, itemTitle: row.itemTitle },
          ],
        },
      },
      tx,
    )
  })
}
