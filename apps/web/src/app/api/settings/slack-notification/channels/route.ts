import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api-auth'
import { slackChannelErrorResponse } from '@/lib/slack-channel-errors'
import { listSlackChannels } from '@/lib/slack-channels'

/** 通知先に選べるチャンネル。非公開チャンネルの名前を含むため admin のみ。`?refresh=true` で取り直す */
export const GET = withAuth(
  { sessionOnly: true, permission: ['settings', 'update'], mapError: slackChannelErrorResponse },
  async ({ req }) => {
    const refresh = new URL(req.url).searchParams.get('refresh') === 'true'
    return NextResponse.json(await listSlackChannels({ refresh }))
  },
)
