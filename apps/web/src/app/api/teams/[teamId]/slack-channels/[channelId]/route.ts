import { NextResponse } from 'next/server'
import { z } from 'zod'
import { removeTeamSlackChannel } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema, slackChannelIdSchema } from '@/lib/schemas'
import { teamErrorResponse } from '@/lib/team-errors'

const paramsSchema = z.object({ teamId: idSchema, channelId: slackChannelIdSchema })

export const DELETE = withAuth(
  {
    sessionOnly: true,
    permission: ['team', 'manage_notifications'],
    params: paramsSchema,
    mapError: teamErrorResponse,
  },
  async ({ organizationId, role, actor, params }) => {
    await removeTeamSlackChannel({ actor, organizationId, role, ...params })
    return NextResponse.json({ success: true })
  },
)
