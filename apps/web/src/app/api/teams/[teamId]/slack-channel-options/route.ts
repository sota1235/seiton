import { NextResponse } from 'next/server'
import { z } from 'zod'
import { assertTeamNotificationsManageable } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'
import { listSlackChannels, listSlackChannelsVisibleTo } from '@/lib/slack-channels'
import { slackVisibility } from '@/lib/slack-visibility'
import { teamSlackErrorResponse } from '@/lib/team-errors'

const paramsSchema = z.object({ teamId: idSchema })

/** 通知チャンネルに選べる Slack チャンネル。変更できる人だけに返す。`?refresh=true` で取り直す */
export const GET = withAuth(
  {
    sessionOnly: true,
    permission: ['team', 'manage_notifications'],
    params: paramsSchema,
    mapError: teamSlackErrorResponse,
  },
  async ({ organizationId, userId, role, params: { teamId }, req }) => {
    await assertTeamNotificationsManageable({ teamId, organizationId, userId, role })
    const refresh = new URL(req.url).searchParams.get('refresh') === 'true'
    const { visibleTo } = await slackVisibility({ userId, role })
    return NextResponse.json(
      visibleTo ? await listSlackChannelsVisibleTo(visibleTo, { refresh }) : await listSlackChannels({ refresh }),
    )
  },
)
