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
    permission: ['settings', 'update'],
    params: paramsSchema,
    body: patchSchema,
    mapError: serviceConfigErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    const result = await renameCustomService(organizationId, params.serviceId, body.name, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ service: result })
  },
)

export const DELETE = withAuth(
  { permission: ['settings', 'delete'], params: paramsSchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, userId, params }) => {
    await deleteCustomService(organizationId, params.serviceId, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  },
)
