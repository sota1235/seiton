import { NextResponse } from 'next/server'
import { z } from 'zod'
import { restoreCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

/** アーカイブ済み Credential を稼働中に戻す（spec-inventory-lifecycle.md §3.1） */
export const POST = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await restoreCredential({
      credentialId: parsedParams.data.credentialId,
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
