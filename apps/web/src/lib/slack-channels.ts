import { ErrorCode, WebClient } from '@slack/web-api'

export type SlackChannel = { id: string; name: string; isPrivate: boolean }

const PAGE_SIZE = 200
/** 参加チャンネルが多すぎても応答を返せるよう、取得するページ数を抑える */
const MAX_PAGES = 10

/** 画面にそのまま出せる理由を持つ、一覧取得の失敗 */
export class SlackChannelListError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_CONFIGURED' | 'MISSING_SCOPE' | 'SLACK_ERROR',
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'SlackChannelListError'
  }
}

function slackErrorCode(err: unknown): string | null {
  const { code, data } = (err ?? {}) as { code?: unknown; data?: { error?: unknown } }
  return code === ErrorCode.PlatformError && typeof data?.error === 'string' ? data.error : null
}

/**
 * Slack App が参加しているチャンネルを名前順に返す。
 * 参加していないチャンネルには送れないため、選択肢に含めない
 */
export async function listJoinedSlackChannels(): Promise<SlackChannel[]> {
  const token = process.env['SLACK_BOT_TOKEN']
  if (!token) {
    throw new SlackChannelListError('この環境には Slack のトークンが設定されていません。', 'NOT_CONFIGURED')
  }
  // 画面が結果を待つため、SDK の既定の再試行（最長 30 分）とレート制限の待機はしない
  const client = new WebClient(token, {
    retryConfig: { retries: 0 },
    timeout: 10_000,
    rejectRateLimitedCalls: true,
  })

  const channels: SlackChannel[] = []
  try {
    let cursor: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await client.users.conversations({
        types: 'public_channel,private_channel',
        exclude_archived: true,
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      })
      for (const { id, name, is_private } of res.channels ?? []) {
        if (id && name) channels.push({ id, name, isPrivate: is_private ?? false })
      }
      cursor = res.response_metadata?.next_cursor
      if (!cursor) break
    }
  } catch (err) {
    if (slackErrorCode(err) === 'missing_scope') {
      throw new SlackChannelListError(
        'Slack App に、チャンネルを取得する権限（channels:read・groups:read）がありません。',
        'MISSING_SCOPE',
        { cause: err },
      )
    }
    throw new SlackChannelListError('Slack からチャンネルを取得できませんでした。', 'SLACK_ERROR', { cause: err })
  }
  return channels.sort((a, b) => a.name.localeCompare(b.name))
}
