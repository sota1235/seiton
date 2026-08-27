import { NextResponse } from 'next/server'
import { z } from 'zod'
import { setCredentialPlannedAction } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })
const bodySchema = z.object({
  // null で宣言を取り消す
  plannedAction: z.enum(['revoke']).nullable(),
})

/** 廃止予定の宣言を設定・解除する（spec-inventory-lifecycle.md §5 #1） */
export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const parsedBody = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsedBody.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await setCredentialPlannedAction({
      credentialId: parsedParams.data.credentialId,
      organizationId,
      plannedAction: parsedBody.data.plannedAction,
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
