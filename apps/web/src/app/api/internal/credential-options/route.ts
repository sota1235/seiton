import { NextResponse } from 'next/server'
import { getActiveServices } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'

export const GET = withInternalAuth(async (_req, _ctx, { organizationId }) => {
  const services = await getActiveServices(organizationId)
  return NextResponse.json({ services })
})
