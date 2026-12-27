import { NextResponse } from 'next/server'
import { z } from 'zod'
import { cancelInvitation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { invitationErrorResponse } from '@/lib/invitation-errors'
import { idSchema } from '@/lib/schemas'

export const DELETE = withAuth(
  {
    sessionOnly: true,
    permission: ['user', 'invite'],
    params: z.object({ invitationId: idSchema }),
    mapError: invitationErrorResponse,
  },
  async ({ organizationId, actor, params }) => {
    await cancelInvitation({ organizationId, actor, invitationId: params.invitationId })
    return new NextResponse(null, { status: 204 })
  },
)
