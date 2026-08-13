import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteCustomKeyType, CredentialConfigError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({
  serviceId: idSchema,
  keyTypeId: idSchema,
})

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'settings', 'delete')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await deleteCustomKeyType(organizationId, parsedParams.data.serviceId, parsedParams.data.keyTypeId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof CredentialConfigError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: err.message }, { status: 404 })
      }
      if (err.code === 'PRESET_IMMUTABLE') {
        return NextResponse.json({ error: err.message }, { status: 400 })
      }
      if (err.code === 'IN_USE') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
    }
    throw err
  }
})
