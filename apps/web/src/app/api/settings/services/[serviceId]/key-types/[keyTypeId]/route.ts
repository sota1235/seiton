import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteCustomKeyType } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({
  serviceId: idSchema,
  keyTypeId: idSchema,
})

export const DELETE = withAuth(
  { sessionOnly: true, permission: ['settings', 'delete'], params: paramsSchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, actor, params }) => {
    await deleteCustomKeyType(organizationId, params.serviceId, params.keyTypeId, actor)
    return NextResponse.json({ success: true })
  },
)
