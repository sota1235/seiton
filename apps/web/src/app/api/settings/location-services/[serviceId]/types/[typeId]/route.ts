import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteCustomLocationType } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { locationConfigErrorResponse } from '@/lib/location-config-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({
  serviceId: idSchema,
  typeId: idSchema,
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
    await deleteCustomLocationType(organizationId, parsedParams.data.serviceId, parsedParams.data.typeId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    const errorResponse = locationConfigErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
