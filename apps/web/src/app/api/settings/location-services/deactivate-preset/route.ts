import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deactivateLocationPreset } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { locationConfigErrorResponse } from '@/lib/location-config-errors'
import { idSchema } from '@/lib/schemas'

const bodySchema = z.object({
  serviceId: idSchema,
})

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'settings', 'delete')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    await deactivateLocationPreset(organizationId, parsed.data.serviceId, {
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
