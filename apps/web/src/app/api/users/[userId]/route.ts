import { NextResponse } from 'next/server'
import { z } from 'zod'
import { updateUserRole, UserServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ userId: idSchema })

const updateRoleSchema = z.object({
  role: z.enum(['admin', 'member']),
})

export const PATCH = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'user', 'manage_roles')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = updateRoleSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const user = await updateUserRole({
      targetUserId: parsedParams.data.userId,
      organizationId,
      newRole: parsed.data.role,
      actorId: userId,
    })

    return NextResponse.json({ user })
  } catch (err) {
    if (err instanceof UserServiceError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: 'Not Found' }, { status: 404 })
      }
      if (err.code === 'SELF_ROLE_CHANGE') {
        return NextResponse.json({ error: err.message }, { status: 400 })
      }
    }
    throw err
  }
})
