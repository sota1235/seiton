import { ErrorCode, WebClient } from '@slack/web-api'

export type SlackChannel = { id: string; name: string; isPrivate: boolean; isMember: boolean }

export type SlackChannelList = {
  channels: SlackChannel[]
  /** 上限まで取得しても残りがあった */
  truncated: boolean
}

/** Slack が受け付ける上限（1,000 未満） */
const PAGE_SIZE = 999
/** チャンネルが多すぎても応答を返せるよう、取得するページ数を抑える */
const MAX_PAGES = 10
/** 画面を開くたびに全件を取ると Slack のレート制限（1 分に 20 回ほど）に当たるため、しばらく使い回す */
const CACHE_TTL_MS = 5 * 60 * 1000

/** 画面にそのまま出せる理由を持つ、Slack のチャンネル操作の失敗 */
export class SlackChannelError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_CONFIGURED' | 'MISSING_SCOPE' | 'INVALID_CHANNEL' | 'SLACK_ERROR',
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'SlackChannelError'
  }
}

// トークンは環境に 1 つなので、一覧も環境で 1 つ持てばよい
let cache: { expiresAt: number; list: SlackChannelList } | null = null

export function clearSlackChannelCache(): void {
  cache = null
}

function createClient(): WebClient | null {
  const token = process.env['SLACK_BOT_TOKEN']
  if (!token) return null
  // 画面が結果を待つため、SDK の既定の再試行（最長 30 分）とレート制限の待機はしない
  return new WebClient(token, {
    retryConfig: { retries: 0 },
    timeout: 10_000,
    rejectRateLimitedCalls: true,
  })
}

function slackErrorCode(err: unknown): string | null {
  const { code, data } = (err ?? {}) as { code?: unknown; data?: { error?: unknown } }
  return code === ErrorCode.PlatformError && typeof data?.error === 'string' ? data.error : null
}

/**
 * 通知先に選べるチャンネルを名前順に返す。
 * 公開チャンネルはすべて、非公開チャンネルは Slack App が参加しているものだけが Slack から返る
 */
export async function listSlackChannels({ refresh = false } = {}): Promise<SlackChannelList> {
  if (!refresh && cache && cache.expiresAt > Date.now()) return cache.list

  const client = createClient()
  if (!client) {
    throw new SlackChannelError('この環境には Slack のトークンが設定されていません。', 'NOT_CONFIGURED')
  }

  const channels: SlackChannel[] = []
  let cursor: string | undefined
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await client.conversations.list({
        types: 'public_channel,private_channel',
        exclude_archived: true,
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      })
      for (const { id, name, is_private, is_member } of res.channels ?? []) {
        if (id && name) channels.push({ id, name, isPrivate: is_private ?? false, isMember: is_member ?? false })
      }
      cursor = res.response_metadata?.next_cursor
      if (!cursor) break
    }
  } catch (err) {
    if (slackErrorCode(err) === 'missing_scope') {
      throw new SlackChannelError(
        'Slack App に、チャンネルを取得する権限（channels:read・groups:read）がありません。',
        'MISSING_SCOPE',
        { cause: err },
      )
    }
    throw new SlackChannelError('Slack からチャンネルを取得できませんでした。', 'SLACK_ERROR', { cause: err })
  }

  const list = { channels: channels.sort((a, b) => a.name.localeCompare(b.name)), truncated: Boolean(cursor) }
  cache = { expiresAt: Date.now() + CACHE_TTL_MS, list }
  return list
}

/**
 * Slack App が通知先のチャンネルに送れる状態にする。参加していない公開チャンネルなら参加する。
 * トークンや読み取りの権限がなく確かめられないときは、何もせず成功として扱う（ID を直接入力する環境のため）
 */
export async function ensureSlackChannelJoined(channelId: string): Promise<void> {
  const client = createClient()
  if (!client) return

  let channel
  try {
    channel = (await client.conversations.info({ channel: channelId })).channel
  } catch (err) {
    const code = slackErrorCode(err)
    if (code === 'missing_scope') return
    if (code === 'channel_not_found') {
      throw new SlackChannelError(
        'チャンネルが見つかりません。非公開チャンネルの場合は、先に Slack App を招待してください。',
        'INVALID_CHANNEL',
        { cause: err },
      )
    }
    throw new SlackChannelError('Slack でチャンネルを確認できませんでした。', 'SLACK_ERROR', { cause: err })
  }

  if (channel?.is_archived) {
    throw new SlackChannelError('アーカイブされたチャンネルには通知できません。', 'INVALID_CHANNEL')
  }
  if (channel?.is_member) return

  try {
    await client.conversations.join({ channel: channelId })
  } catch (err) {
    if (slackErrorCode(err) === 'missing_scope') {
      throw new SlackChannelError(
        'Slack App に、チャンネルに参加する権限（channels:join）がありません。Slack でチャンネルに App を招待してから保存してください。',
        'MISSING_SCOPE',
        { cause: err },
      )
    }
    throw new SlackChannelError(
      'Slack App がチャンネルに参加できませんでした。Slack でチャンネルに App を招待してから保存してください。',
      'SLACK_ERROR',
      { cause: err },
    )
  }
  clearSlackChannelCache()
}
