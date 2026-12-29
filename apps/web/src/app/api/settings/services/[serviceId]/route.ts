import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deleteCustomService, renameCustomService } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ serviceId: idSchema })

const patchSchema = z.object({
  name: z.string().min(1).max(100),
})

export const PATCH = withAuth(
  {
    sessionOnly: true,
    permission: ['settings', 'update'],
    params: paramsSchema,
    body: patchSchema,
    mapError: serviceConfigErrorResponse,
  },
  async ({ organizationId, actor, params, body }) => {
    const result = await renameCustomService(organizationId, params.serviceId, body.name, actor)
    return NextResponse.json({ service: result })
  },
)

export const DELETE = withAuth(
  { sessionOnly: true, permission: ['settings', 'delete'], params: paramsSchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, actor, params }) => {
    await deleteCustomService(organizationId, params.serviceId, actor)
    return NextResponse.json({ success: true })
  },
)
