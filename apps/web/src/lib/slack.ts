import { ErrorCode, WebClient } from '@slack/web-api'

let slackClient: WebClient | null = null

export function getSlackClient(): WebClient {
  if (!slackClient) {
    const token = process.env['SLACK_BOT_TOKEN']
    if (!token) {
      throw new Error('SLACK_BOT_TOKEN is not set')
    }
    // 呼び出し元（slack-app）が 10 秒で待つのをやめるため、SDK の既定の再試行（最長 30 分）はしない。
    // 失敗を伝えたあとに DM が届くのも防ぐ
    slackClient = new WebClient(token, { retryConfig: { retries: 0 }, timeout: 5_000, rejectRateLimitedCalls: true })
  }
  return slackClient
}

/** Slack が処理を断ったときの理由（user_not_found など）。通信の失敗などは null */
export function slackErrorCode(err: unknown): string | null {
  const { code, data } = (err ?? {}) as { code?: unknown; data?: { error?: unknown } }
  return code === ErrorCode.PlatformError && typeof data?.error === 'string' ? data.error : null
}
