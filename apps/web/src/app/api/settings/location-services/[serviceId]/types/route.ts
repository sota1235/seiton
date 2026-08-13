import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createCustomLocationType, LocationConfigError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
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
    if (err instanceof LocationConfigError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: err.message }, { status: 404 })
      }
      if (err.code === 'DUPLICATE') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
      if (err.code === 'INACTIVE_SERVICE') {
        return NextResponse.json({ error: err.message }, { status: 400 })
      }
    }
    throw err
  }
})
