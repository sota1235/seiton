import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteOnePasswordSyncTarget } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'
import { onepasswordSyncTargetErrorResponse } from '@/lib/onepassword-sync-target-errors'

const paramsSchema = z.object({ id: idSchema, targetId: idSchema })

/**
 * DELETE: 同期対象の行削除（未検出行などの整理用）。
 * approved の行は Location の同期対象そのものなので削除できない（409。先に同期解除する）。
 * NOTE: 同期タグが付いたままのアイテムの行を削除すると、次回スキャンで候補として
 * 再検出される（行 = 却下の記憶のため）。UI 側は未検出・タグ外れの行のみに削除を出す
 */
export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })

  try {
    await deleteOnePasswordSyncTarget({
      integrationId: parsed.data.id,
      organizationId,
      targetId: parsed.data.targetId,
      actorType: 'user',
      actorId: userId,
    })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    const response = onepasswordSyncTargetErrorResponse(err)
    if (response) return response
    throw err
  }
})
