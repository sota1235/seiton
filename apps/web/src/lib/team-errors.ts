import { NextResponse } from 'next/server'
import { TeamServiceError } from '@seiton/db'
import { slackChannelErrorResponse } from './slack-channel-errors'

/**
 * TeamServiceError を HTTP レスポンスに変換する。
 * TeamServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function teamErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof TeamServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    case 'FORBIDDEN':
      return NextResponse.json({ error: err.message }, { status: 403 })
    case 'DUPLICATE_NAME':
    case 'DUPLICATE_CHANNEL':
    case 'TOO_MANY_CHANNELS':
    case 'ALREADY_MEMBER':
      return NextResponse.json({ error: err.message }, { status: 409 })
    default:
      return null
  }
}

/** チームの通知チャンネルの操作で起きる、チームと Slack 両方のエラーを変換する */
export function teamSlackErrorResponse(err: unknown): NextResponse | null {
  return teamErrorResponse(err) ?? slackChannelErrorResponse(err)
}
