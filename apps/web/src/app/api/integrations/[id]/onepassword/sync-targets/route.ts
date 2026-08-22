import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  ONEPASSWORD_SYNC_TARGET_MAX_ROWS,
  ONEPASSWORD_SYNC_TARGET_STATUSES,
  OnePasswordSyncTargetError,
  listOnePasswordSyncTargets,
  updateOnePasswordSyncTargetStatuses,
} from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'
import { deriveOnePasswordSyncTargetWarnings } from '@/lib/onepassword-sync-target-warnings'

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

function errorResponse(err: unknown): NextResponse | null {
  if (err instanceof OnePasswordSyncTargetError) {
    if (err.code === 'NOT_FOUND') {
      return NextResponse.json({ error: err.message }, { status: 404 })
    }
    if (err.code === 'INVALID_TRANSITION' || err.code === 'APPROVED_NOT_DELETABLE') {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
    }
    if (err.code === 'APPROVED_LIMIT_EXCEEDED') {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
    }
  }
  return null
}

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
    const response = errorResponse(err)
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

  const bodyParsed = patchBodySchema.safeParse(await req.json())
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
    return NextResponse.json({ updated: applied })
  } catch (err) {
    const response = errorResponse(err)
    if (response) return response
    throw err
  }
})
