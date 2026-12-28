import { NextResponse } from 'next/server'
import { z } from 'zod'
import { forwardInputRequest, inputRequestErrorResponse } from '@/lib/input-request'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { idSchema, slackUserIdSchema } from '@/lib/schemas'

/** 依頼された人が、同じ組織のほかの人に転送する。Slack の「ほかの人に頼む」から呼ばれる */
export const POST = withInternalAuth(
  {
    params: z.object({ locationId: idSchema }),
    body: z.object({ targetSlackUserId: slackUserIdSchema }),
    mapError: inputRequestErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    await forwardInputRequest({
      organizationId,
      locationId: params.locationId,
      targetSlackUserId: body.targetSlackUserId,
      actor: { actorType: 'slack_user', actorId: userId },
    })
    return NextResponse.json({ ok: true })
  },
)
