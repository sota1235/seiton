import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getSlackNotificationChannel, updateSlackNotificationChannel } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { slackChannelIdSchema } from '@/lib/schemas'
import { slackChannelErrorResponse } from '@/lib/slack-channel-errors'
import { ensureSlackChannelJoined } from '@/lib/slack-channels'

const bodySchema = z.object({ channelId: slackChannelIdSchema.nullable() })

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  return NextResponse.json({ channelId: await getSlackNotificationChannel(organizationId) })
})

/**
 * 参加していない公開チャンネルなら Slack App を参加させてから保存する。channelId に null を渡すと通知を止める。
 * 通知先を付け替えられないよう、API トークンからは変更できない
 */
export const PUT = withAuth(
  { sessionOnly: true, permission: ['settings', 'update'], body: bodySchema, mapError: slackChannelErrorResponse },
  async ({ organizationId, actor, body }) => {
    if (body.channelId) await ensureSlackChannelJoined(body.channelId)
    await updateSlackNotificationChannel({ organizationId, actor, channelId: body.channelId })
    return NextResponse.json({ channelId: body.channelId })
  },
)
