import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteCustomLocationType } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({
  serviceId: idSchema,
  typeId: idSchema,
})

export const DELETE = withAuth(
  { sessionOnly: true, permission: ['settings', 'delete'], params: paramsSchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, actor, params }) => {
    await deleteCustomLocationType(organizationId, params.serviceId, params.typeId, actor)
    return NextResponse.json({ success: true })
  },
)
