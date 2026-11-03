import { NextResponse } from 'next/server'
import { z } from 'zod'
import { updateManualLocation, deleteManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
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

export const PATCH = withAuth(
  {
    permission: ['inventory', 'update'],
    params: paramsSchema,
    body: patchSchema,
    mapError: credentialErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    const location = await updateManualLocation({
      locationId: params.locationId,
      organizationId,
      updates: body,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ location })
  },
)

export const DELETE = withAuth(
  { permission: ['inventory', 'delete'], params: paramsSchema, mapError: credentialErrorResponse },
  async ({ organizationId, userId, params }) => {
    await deleteManualLocation({
      locationId: params.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
