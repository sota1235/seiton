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
  { sessionOnly: true, permission: ['settings', 'delete'], body: bodySchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, actor, body }) => {
    await deactivatePreset(organizationId, body.serviceId, actor)
    return NextResponse.json({ success: true })
  },
)
