import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addCredentialAdmin, removeCredentialAdmin, AdminServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

const addAdminSchema = z.object({
  userId: userIdSchema,
})

const removeAdminSchema = z.object({
  userId: userIdSchema,
})

export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'manage_admins')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = addAdminSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const admin = await addCredentialAdmin({
      credentialId: parsedParams.data.credentialId,
      userId: parsed.data.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ admin }, { status: 201 })
  } catch (err) {
    if (err instanceof AdminServiceError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: 'Not Found' }, { status: 404 })
      }
      if (err.code === 'ALREADY_ADMIN') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
    }
    throw err
  }
})

export const DELETE = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'manage_admins')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = removeAdminSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    await removeCredentialAdmin({
      credentialId: parsedParams.data.credentialId,
      userId: parsed.data.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof AdminServiceError && err.code === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }
    throw err
  }
})
