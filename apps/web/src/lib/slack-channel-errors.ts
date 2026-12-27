import { NextResponse } from 'next/server'
import { SlackChannelError } from './slack-channels'

const STATUS = { NOT_CONFIGURED: 503, MISSING_SCOPE: 502, SLACK_ERROR: 502, INVALID_CHANNEL: 400 } as const

export function slackChannelErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof SlackChannelError)) return null
  if (STATUS[err.code] === 502) console.error('[slack-channels]', err)
  return NextResponse.json({ error: err.message, code: err.code }, { status: STATUS[err.code] })
}
