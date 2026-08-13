import { NextResponse } from 'next/server'
import { z } from 'zod'
import { activatePreset } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const bodySchema = z.object({
  presetId: idSchema,
})

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'settings', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const result = await activatePreset(organizationId, parsed.data.presetId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    const errorResponse = serviceConfigErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
