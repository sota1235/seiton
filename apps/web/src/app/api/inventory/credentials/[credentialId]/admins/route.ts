import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addCredentialAdmin, removeCredentialAdmin } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { adminErrorResponse } from '@/lib/admin-errors'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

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
    const admin = await addCredentialAdmin({
      credentialId: params.credentialId,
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
    await removeCredentialAdmin({
      credentialId: params.credentialId,
      userId: body.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
