import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createCustomKeyType } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ serviceId: idSchema })

const postSchema = z.object({
  name: z.string().min(1).max(100),
})

export const POST = withAuth(
  {
    permission: ['settings', 'create'],
    params: paramsSchema,
    body: postSchema,
    mapError: serviceConfigErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    const result = await createCustomKeyType(organizationId, params.serviceId, body.name, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ keyType: result }, { status: 201 })
  },
)
