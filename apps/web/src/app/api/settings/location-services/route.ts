import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getActiveLocationServices, createCustomLocationService, LocationConfigError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'

const postSchema = z.object({
  name: z.string().min(1).max(100),
})

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const services = await getActiveLocationServices(organizationId)
  return NextResponse.json({ services })
})

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'settings', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = postSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const result = await createCustomLocationService(organizationId, parsed.data.name, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ service: result }, { status: 201 })
  } catch (err) {
    if (err instanceof LocationConfigError && err.code === 'DUPLICATE') {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    throw err
  }
})
