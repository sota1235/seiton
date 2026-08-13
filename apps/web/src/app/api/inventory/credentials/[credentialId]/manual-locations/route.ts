import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createManualLocation, linkLocationToCredential, CredentialServiceError, LocationConfigError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema, locationIdentifierSchema, noteSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

const postSchema = z.object({
  identifier: locationIdentifierSchema,
  serviceId: idSchema,
  typeId: idSchema,
  note: noteSchema.optional(),
})

export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'create')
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
    const location = await createManualLocation({
      organizationId,
      identifier: parsed.data.identifier,
      serviceId: parsed.data.serviceId,
      typeId: parsed.data.typeId,
      note: parsed.data.note,
      actorType: 'user',
      actorId: userId,
    })

    await linkLocationToCredential({
      credentialId,
      locationId: location.id,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ location }, { status: 201 })
  } catch (err) {
    if (err instanceof LocationConfigError && err.code === 'TENANT_MISMATCH') {
      return NextResponse.json({ error: err.message }, { status: 400 })
    }
    if (err instanceof CredentialServiceError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: 'Not Found' }, { status: 404 })
      }
      if (err.code === 'DUPLICATE') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
    }
    throw err
  }
})
