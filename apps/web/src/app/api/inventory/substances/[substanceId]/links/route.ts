import { NextResponse } from 'next/server'
import { z } from 'zod'
import { linkLocationToSubstance, unlinkLocationFromSubstance, SubstanceServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'

const paramsSchema = z.object({ substanceId: z.string().min(1) })

const postSchema = z.object({
  locationId: z.string().min(1),
})

const deleteSchema = z.object({
  locationId: z.string().min(1),
})

export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'manage_links')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { substanceId } = parsedParams.data

  const body = await req.json()
  const parsed = postSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    await linkLocationToSubstance({
      substanceId,
      locationId: parsed.data.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true }, { status: 201 })
  } catch (err) {
    if (err instanceof SubstanceServiceError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: 'Not Found' }, { status: 404 })
      }
      if (err.code === 'ALREADY_LINKED') {
        return NextResponse.json({ error: 'Already linked' }, { status: 409 })
      }
    }
    throw err
  }
})

export const DELETE = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'manage_links')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { substanceId } = parsedParams.data

  const body = await req.json()
  const parsed = deleteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    await unlinkLocationFromSubstance({
      substanceId,
      locationId: parsed.data.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true }, { status: 200 })
  } catch (err) {
    if (err instanceof SubstanceServiceError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: 'Not Found' }, { status: 404 })
      }
    }
    throw err
  }
})
