import { NextResponse } from 'next/server'
import { z } from 'zod'
import { restoreManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ locationId: idSchema })

/**
 * アーカイブ済みの手動 Location を復元する（spec-inventory-lifecycle.md §3.1 / §9）。
 * 同一識別子の active 行がある場合は 409（DUPLICATE）を返す
 */
export const POST = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await restoreManualLocation({
      locationId: parsedParams.data.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
