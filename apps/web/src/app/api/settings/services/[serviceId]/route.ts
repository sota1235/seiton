import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteCustomService, renameCustomService } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ serviceId: idSchema })

const patchSchema = z.object({
  name: z.string().min(1).max(100),
})

export const PATCH = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'settings', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = patchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const result = await renameCustomService(organizationId, parsedParams.data.serviceId, parsed.data.name, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ service: result })
  } catch (err) {
    const errorResponse = serviceConfigErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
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
    await deleteCustomService(organizationId, parsedParams.data.serviceId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    const errorResponse = serviceConfigErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
