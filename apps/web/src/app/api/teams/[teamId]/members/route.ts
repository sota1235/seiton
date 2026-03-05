import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addTeamMember, removeTeamMember, TeamServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ teamId: idSchema })

const addMemberSchema = z.object({
  userId: userIdSchema,
})

const removeMemberSchema = z.object({
  userId: userIdSchema,
})

export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'team', 'manage_members')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = addMemberSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const member = await addTeamMember({
      teamId: parsedParams.data.teamId,
      userId: parsed.data.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ member }, { status: 201 })
  } catch (err) {
    if (err instanceof TeamServiceError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: 'Not Found' }, { status: 404 })
      }
      if (err.code === 'ALREADY_MEMBER') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
    }
    throw err
  }
})

export const DELETE = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'team', 'manage_members')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = removeMemberSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    await removeTeamMember({
      teamId: parsedParams.data.teamId,
      userId: parsed.data.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof TeamServiceError && err.code === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }
    throw err
  }
})
