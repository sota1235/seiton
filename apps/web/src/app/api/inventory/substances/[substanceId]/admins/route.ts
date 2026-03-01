import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addSubstanceAdmin, removeSubstanceAdmin, AdminServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ substanceId: z.string().min(1).max(36) })

const addAdminSchema = z.object({
  userId: userIdSchema,
})

const removeAdminSchema = z.object({
  userId: userIdSchema,
})

export const POST = withAuth(async (req, ctx, { organizationId, userId }) => {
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
    const admin = await addSubstanceAdmin({
      substanceId: parsedParams.data.substanceId,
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

export const DELETE = withAuth(async (req, ctx, { organizationId, userId }) => {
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
    await removeSubstanceAdmin({
      substanceId: parsedParams.data.substanceId,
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
