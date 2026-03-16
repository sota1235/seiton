import { NextResponse } from 'next/server'
import { getServicePresets } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const presets = await getServicePresets(organizationId)
  return NextResponse.json({ presets })
})
