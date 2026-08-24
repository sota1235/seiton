import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  ONEPASSWORD_SYNC_TARGET_MAX_ROWS,
  ONEPASSWORD_SYNC_TARGET_STATUSES,
  listOnePasswordSyncTargets,
  onepasswordSyncTargetChangesAffectLocations,
  updateOnePasswordSyncTargetStatuses,
} from '@seiton/db'
import { getScanQueue, requestScan } from '@seiton/queue'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'
import { deriveOnePasswordSyncTargetWarnings } from '@/lib/onepassword-sync-target-warnings'
import { onepasswordSyncTargetErrorResponse } from '@/lib/onepassword-sync-target-errors'

const paramsSchema = z.object({ id: idSchema })

const patchBodySchema = z
  .object({
    updates: z
      .array(
        z.object({
          id: idSchema,
          status: z.enum(ONEPASSWORD_SYNC_TARGET_STATUSES),
        }),
      )
      .min(1)
      .max(ONEPASSWORD_SYNC_TARGET_MAX_ROWS),
  })
  .strict()

/**
 * GET: 同期対象（候補・同期中・却下済み）の一覧。
 * 1Password への live 呼び出しは行わず DB のみを参照する
 * （spec-integration-1password.md §7。レートを消費せず、トークンもブラウザに渡らない）
 */
export const GET = withAuth(async (_req, ctx, authCtx) => {
  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })

  try {
    const targets = await listOnePasswordSyncTargets({
      integrationId: parsed.data.id,
      organizationId,
    })
    return NextResponse.json({
      syncTargets: targets.map((target) => ({
        id: target.id,
        vaultId: target.vaultId,
        vaultName: target.vaultName,
        itemId: target.itemId,
        itemTitle: target.itemTitle,
        status: target.status,
        firstDetectedAt: target.firstDetectedAt,
        lastSeenAt: target.lastSeenAt,
        warnings: deriveOnePasswordSyncTargetWarnings(target),
      })),
    })
  } catch (err) {
    const response = onepasswordSyncTargetErrorResponse(err)
    if (response) return response
    throw err
  }
})

/** PATCH: 状態遷移の一括適用（候補の承認 / 却下・同期解除 / 再検討） */
export const PATCH = withAuth(async (req: NextRequest, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })

  const bodyParsed = patchBodySchema.safeParse(await req.json().catch(() => null))
  if (!bodyParsed.success) {
    return NextResponse.json({ error: '変更内容の形式が正しくありません' }, { status: 400 })
  }

  try {
    const applied = await updateOnePasswordSyncTargetStatuses({
      integrationId: parsed.data.id,
      organizationId,
      updates: bodyParsed.data.updates,
      actorType: 'user',
      actorId: userId,
    })

    // Location に影響する変更（承認・承認済みの同期解除）は、次回スキャンを待たずに
    // 反映されるようスキャンを自動投入する。変更の保存自体は完了しているため、
    // 投入の失敗・実行中による見送りはエラーにせず scanQueued で伝える
    let scanQueued = false
    if (
      onepasswordSyncTargetChangesAffectLocations(applied) &&
      !requirePermission(authCtx, 'integration', 'trigger_scan')
    ) {
      try {
        const queue = await getScanQueue()
        const result = await requestScan(queue, {
          integrationId: parsed.data.id,
          organizationId,
          trigger: 'manual',
          triggeredBy: userId,
        })
        scanQueued = result.status !== 'already_active'
      } catch (err) {
        console.error('[integrations] 同期対象の変更後のスキャン投入に失敗しました', err)
      }
    }

    return NextResponse.json({ updated: applied, scanQueued })
  } catch (err) {
    const response = onepasswordSyncTargetErrorResponse(err)
    if (response) return response
    throw err
  }
})
