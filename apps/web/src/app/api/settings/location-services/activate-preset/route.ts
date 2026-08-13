import { NextResponse } from 'next/server'
import { z } from 'zod'
import { activateLocationPreset, LocationConfigError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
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
    const result = await activateLocationPreset(organizationId, parsed.data.presetId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    if (err instanceof LocationConfigError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: err.message }, { status: 404 })
      }
      if (err.code === 'DUPLICATE') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
    }
    throw err
  }
})
