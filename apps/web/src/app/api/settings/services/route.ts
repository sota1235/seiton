import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getActiveServices, createCustomService } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'

const postSchema = z.object({
  name: z.string().min(1).max(100),
})

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const services = await getActiveServices(organizationId)
  return NextResponse.json({ services })
})

export const POST = withAuth(
  { permission: ['settings', 'create'], body: postSchema, mapError: serviceConfigErrorResponse },
  async ({ organizationId, userId, body }) => {
    const result = await createCustomService(organizationId, body.name, {
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ service: result }, { status: 201 })
  },
)
