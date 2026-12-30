import { NextResponse } from 'next/server'
import { z } from 'zod'
import { updateLocation, deleteManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, locationIdentifierSchema, locationNameSchema, noteSchema } from '@/lib/schemas'

const paramsSchema = z.object({ locationId: idSchema })

const patchSchema = z
  .object({
    // 空文字は「名前なし」として扱う
    name: locationNameSchema.nullable().optional().transform((v) => (v === '' ? null : v)),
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
  async ({ organizationId, actor, params, body }) => {
    const location = await updateLocation({
      locationId: params.locationId,
      organizationId,
      updates: body,
      actor,
    })

    return NextResponse.json({ location })
  },
)

export const DELETE = withAuth(
  { permission: ['inventory', 'delete'], params: paramsSchema, mapError: credentialErrorResponse },
  async ({ organizationId, actor, params }) => {
    await deleteManualLocation({
      locationId: params.locationId,
      organizationId,
      actor,
    })

    return NextResponse.json({ success: true })
  },
)
