import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deactivatePreset } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const bodySchema = z.object({
  serviceId: idSchema,
})

export const POST = withAuth(
  { permission: ['settings', 'delete'], body: bodySchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, userId, body }) => {
    await deactivatePreset(organizationId, body.serviceId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  },
)
