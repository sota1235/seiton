import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createCustomLocationType } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { locationConfigErrorResponse } from '@/lib/location-config-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ serviceId: idSchema })

const postSchema = z.object({
  name: z.string().min(1).max(100),
})

export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'settings', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = postSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const result = await createCustomLocationType(
      organizationId,
      parsedParams.data.serviceId,
      parsed.data.name,
      { actorType: 'user', actorId: userId },
    )
    return NextResponse.json({ type: result }, { status: 201 })
  } catch (err) {
    const errorResponse = locationConfigErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
