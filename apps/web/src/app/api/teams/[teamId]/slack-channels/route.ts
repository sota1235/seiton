import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addTeamSlackChannel, assertTeamNotificationsManageable, getTeamSlackChannels } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema, slackChannelIdSchema } from '@/lib/schemas'
import { ensureSlackChannelJoined } from '@/lib/slack-channels'
import { slackVisibility } from '@/lib/slack-visibility'
import { teamSlackErrorResponse } from '@/lib/team-errors'

const paramsSchema = z.object({ teamId: idSchema })
const bodySchema = z.object({ channelId: slackChannelIdSchema })

/** チームの通知チャンネルと、呼び出し元が変更できるかどうか */
export const GET = withAuth(
  { params: paramsSchema, mapError: teamSlackErrorResponse },
  async ({ organizationId, userId, role, params }) =>
    NextResponse.json(await getTeamSlackChannels({ teamId: params.teamId, organizationId, userId, role })),
)

/** 通知チャンネルを追加する。org admin とチームのメンバーだけができる */
export const POST = withAuth(
  {
    sessionOnly: true,
    permission: ['team', 'manage_notifications'],
    params: paramsSchema,
    body: bodySchema,
    mapError: teamSlackErrorResponse,
  },
  async ({ organizationId, userId, role, actor, params: { teamId }, body: { channelId } }) => {
    // 権限のない人の操作で Slack App をチャンネルに参加させないよう、先に確かめる
    await assertTeamNotificationsManageable({ teamId, organizationId, userId, role })
    await ensureSlackChannelJoined(channelId, await slackVisibility({ userId, role }))
    await addTeamSlackChannel({ actor, teamId, organizationId, role, channelId })
    return NextResponse.json({ channelId }, { status: 201 })
  },
)
