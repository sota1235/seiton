import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addLocationAdmin, removeLocationAdmin } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { adminErrorResponse } from '@/lib/admin-errors'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ nhiId: idSchema })

const adminSchema = z.object({
  userId: userIdSchema,
})

export const POST = withAuth(
  {
    permission: ['inventory', 'manage_admins'],
    params: paramsSchema,
    body: adminSchema,
    mapError: adminErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    const admin = await addLocationAdmin({
      locationId: params.nhiId,
      userId: body.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ admin }, { status: 201 })
  },
)

export const DELETE = withAuth(
  {
    permission: ['inventory', 'manage_admins'],
    params: paramsSchema,
    body: adminSchema,
    mapError: adminErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    await removeLocationAdmin({
      locationId: params.nhiId,
      userId: body.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
