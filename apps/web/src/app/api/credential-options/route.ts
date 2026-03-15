import { NextResponse } from 'next/server'
import { getActiveServices } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const services = await getActiveServices(organizationId)
  return NextResponse.json({ services })
})
