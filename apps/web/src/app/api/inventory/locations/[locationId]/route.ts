import { NextResponse } from 'next/server'
import { z } from 'zod'
import { updateManualLocation, deleteManualLocation, CredentialServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, locationIdentifierSchema, noteSchema } from '@/lib/schemas'

const paramsSchema = z.object({ locationId: idSchema })

const patchSchema = z
  .object({
    identifier: locationIdentifierSchema.optional(),
    serviceId: idSchema.optional(),
    typeId: idSchema.optional(),
    note: noteSchema.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: '更新する項目を指定してください',
  })


export const PATCH = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'update')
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
    const location = await updateManualLocation({
      locationId: parsedParams.data.locationId,
      organizationId,
      updates: parsed.data,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ location })
  } catch (err) {
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'delete')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await deleteManualLocation({
      locationId: parsedParams.data.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
