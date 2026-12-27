import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getSlackNotificationChannel, updateSlackNotificationChannel } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { slackChannelIdSchema } from '@/lib/schemas'

const bodySchema = z.object({ channelId: slackChannelIdSchema.nullable() })

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  return NextResponse.json({ channelId: await getSlackNotificationChannel(organizationId) })
})

/** channelId に null を渡すと通知を止める。通知先を付け替えられないよう、API トークンからは変更できない */
export const PUT = withAuth(
  { sessionOnly: true, permission: ['settings', 'update'], body: bodySchema },
  async ({ organizationId, actor, body }) => {
    await updateSlackNotificationChannel({ organizationId, actor, channelId: body.channelId })
    return NextResponse.json({ channelId: body.channelId })
  },
)
