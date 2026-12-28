import { NextResponse } from 'next/server'
import { z } from 'zod'
import { declineInput, inputRequestErrorResponse } from '@/lib/input-request'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { idSchema } from '@/lib/schemas'

/** 依頼された人が「わからない」と答える */
export const POST = withInternalAuth(
  { params: z.object({ locationId: idSchema }), mapError: inputRequestErrorResponse },
  async ({ organizationId, userId, params }) => {
    await declineInput({
      organizationId,
      locationId: params.locationId,
      actor: { actorType: 'slack_user', actorId: userId },
    })
    return NextResponse.json({ ok: true })
  },
)
