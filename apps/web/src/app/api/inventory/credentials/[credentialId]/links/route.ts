import { NextResponse } from 'next/server'
import { z } from 'zod'
import { linkLocationToCredential, unlinkLocationFromCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'

const paramsSchema = z.object({ credentialId: z.string().min(1) })

const linkSchema = z.object({
  locationId: z.string().min(1),
})

export const POST = withAuth(
  {
    permission: ['inventory', 'manage_links'],
    params: paramsSchema,
    body: linkSchema,
    mapError: credentialErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    await linkLocationToCredential({
      credentialId: params.credentialId,
      locationId: body.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true }, { status: 201 })
  },
)

export const DELETE = withAuth(
  {
    permission: ['inventory', 'manage_links'],
    params: paramsSchema,
    body: linkSchema,
    mapError: credentialErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    await unlinkLocationFromCredential({
      credentialId: params.credentialId,
      locationId: body.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true }, { status: 200 })
  },
)
