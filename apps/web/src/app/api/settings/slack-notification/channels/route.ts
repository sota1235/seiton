import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api-auth'
import { listJoinedSlackChannels, SlackChannelListError } from '@/lib/slack-channels'

/** 通知先に選べるチャンネル（Slack App が参加しているもの）。非公開チャンネルの名前を含むため admin のみ */
export const GET = withAuth({ sessionOnly: true, permission: ['settings', 'update'] }, async () => {
  try {
    return NextResponse.json({ channels: await listJoinedSlackChannels() })
  } catch (err) {
    if (!(err instanceof SlackChannelListError)) throw err
    if (err.code !== 'NOT_CONFIGURED') console.error('[slack-channels]', err)
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.code === 'NOT_CONFIGURED' ? 503 : 502 },
    )
  }
})
