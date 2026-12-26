import { NextResponse } from 'next/server'
import { z } from 'zod'
import { activatePreset } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const bodySchema = z.object({
  presetId: idSchema,
})

export const POST = withAuth(
  { permission: ['settings', 'create'], body: bodySchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, userId, body }) => {
    const result = await activatePreset(organizationId, body.presetId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json(result, { status: 201 })
  },
)
