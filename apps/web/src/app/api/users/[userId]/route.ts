import { NextResponse } from 'next/server'
import { z } from 'zod'
import { removeUser, updateUserRole } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { userErrorResponse } from '@/lib/user-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ userId: idSchema })

const updateRoleSchema = z.object({
  role: z.enum(['admin', 'member']),
})

export const PATCH = withAuth(
  {
    sessionOnly: true,
    permission: ['user', 'manage_roles'],
    params: paramsSchema,
    body: updateRoleSchema,
    mapError: userErrorResponse,
  },
  async ({ organizationId, actor, params, body }) => {
    const user = await updateUserRole({
      targetUserId: params.userId,
      organizationId,
      newRole: body.role,
      actor,
    })

    return NextResponse.json({ user })
  },
)

/** ユーザーを組織から外す */
export const DELETE = withAuth(
  { sessionOnly: true, permission: ['user', 'delete'], params: paramsSchema, mapError: userErrorResponse },
  async ({ organizationId, actor, params }) => {
    await removeUser({ targetUserId: params.userId, organizationId, actor })
    return new NextResponse(null, { status: 204 })
  },
)
