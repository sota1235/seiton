import { NextResponse } from 'next/server'
import { z } from 'zod'
import { revokeApiToken } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { apiTokenErrorResponse } from '@/lib/api-token-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ tokenId: idSchema })

/** 失効。admin は他人のトークンも失効できる */
export const DELETE = withAuth(
  { sessionOnly: true, params: paramsSchema, mapError: apiTokenErrorResponse },
  async ({ organizationId, role, actor, params }) => {
    await revokeApiToken({ tokenId: params.tokenId, organizationId, requesterRole: role, actor })
    return NextResponse.json({ success: true })
  },
)
