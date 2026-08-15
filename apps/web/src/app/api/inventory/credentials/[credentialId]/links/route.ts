import { NextResponse } from 'next/server'
import { z } from 'zod'
import { linkLocationToCredential, unlinkLocationFromCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'

const paramsSchema = z.object({ credentialId: z.string().min(1) })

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
  const { credentialId } = parsedParams.data

  const body = await req.json()
  const parsed = postSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    await linkLocationToCredential({
      credentialId,
      locationId: parsed.data.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true }, { status: 201 })
  } catch (err) {
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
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
  const { credentialId } = parsedParams.data

  const body = await req.json()
  const parsed = deleteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    await unlinkLocationFromCredential({
      credentialId,
      locationId: parsed.data.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true }, { status: 200 })
  } catch (err) {
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
