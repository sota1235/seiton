import { WebClient, type WebClientOptions } from '@slack/web-api'

/** Slack API の応答を待つ上限（ミリ秒） */
const SLACK_API_TIMEOUT_MS = 10_000

/**
 * Slack の Web API クライアントの設定。
 *
 * - web は API リクエストの処理中に Slack を呼ぶため、Slack 側の遅延や障害で
 *   応答を止めないようにする。SDK の既定は「約 30 分かけて 10 回再試行」
 *   「レート制限時は Retry-After の秒数だけ待って再試行」で、その間リクエストが
 *   返らなくなる。再試行はせず、失敗をそのまま呼び出し元に返す。
 * - 通信エラー（タイムアウト・接続断）のとき、SDK は既定で元のエラー（HTTP クライアントの
 *   エラー）を付けて投げる。そこにはリクエストヘッダ（`Authorization: Bearer <ボットトークン>`）が
 *   含まれるため、呼び出し側がエラーをログに出すとトークンがログに残る。付けさせない。
 */
export const SLACK_CLIENT_OPTIONS = {
  timeout: SLACK_API_TIMEOUT_MS,
  retryConfig: { retries: 0 },
  rejectRateLimitedCalls: true,
  attachOriginalToWebAPIRequestError: false,
} satisfies WebClientOptions

let slackClient: WebClient | null = null

export function getSlackClient(): WebClient {
  if (!slackClient) {
    const token = process.env['SLACK_BOT_TOKEN']
    if (!token) {
      throw new Error('SLACK_BOT_TOKEN is not set')
    }
    slackClient = new WebClient(token, SLACK_CLIENT_OPTIONS)
  }
  return slackClient
}
