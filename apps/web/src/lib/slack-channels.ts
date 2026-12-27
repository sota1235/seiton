import { ErrorCode, WebClient } from '@slack/web-api'

export type SlackChannel = {
  id: string
  name: string
  isPrivate: boolean
  /** 社外と共有している（Slack コネクト。承認待ちを含む）。通知先には選べない */
  isExternal: boolean
  /** Slack App が参加している */
  isMember: boolean
}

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
/** 更新を繰り返してもレート制限に当たらないよう、この間は取り直さない */
const MIN_REFRESH_INTERVAL_MS = 30 * 1000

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
let cache: { fetchedAt: number; list: SlackChannelList } | null = null
let inFlight: Promise<SlackChannelList> | null = null

export function clearSlackChannelCache(): void {
  cache = null
  inFlight = null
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

function isExternallyShared(channel: { is_ext_shared?: boolean; is_pending_ext_shared?: boolean }): boolean {
  return Boolean(channel.is_ext_shared || channel.is_pending_ext_shared)
}

/**
 * チャンネルを名前順に返す。
 * 公開チャンネルはすべて、非公開チャンネルは Slack App が参加しているものだけが Slack から返る。
 * 社外と共有しているものは、設定済みのチャンネル名を表示できるよう isExternal を付けて含める
 */
export async function listSlackChannels({ refresh = false } = {}): Promise<SlackChannelList> {
  const maxAge = refresh ? MIN_REFRESH_INTERVAL_MS : CACHE_TTL_MS
  if (cache && Date.now() - cache.fetchedAt < maxAge) return cache.list
  if (inFlight) return inFlight

  const request = fetchSlackChannels()
  inFlight = request
  try {
    const list = await request
    // 取得中に clearSlackChannelCache が呼ばれていたら、古い結果を残さない
    if (inFlight === request) cache = { fetchedAt: Date.now(), list }
    return list
  } finally {
    if (inFlight === request) inFlight = null
  }
}

async function fetchSlackChannels(): Promise<SlackChannelList> {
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
      for (const channel of res.channels ?? []) {
        const { id, name, is_private, is_member } = channel
        if (!id || !name) continue
        channels.push({
          id,
          name,
          isPrivate: is_private ?? false,
          isExternal: isExternallyShared(channel),
          isMember: is_member ?? false,
        })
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

  return { channels: channels.sort((a, b) => a.name.localeCompare(b.name)), truncated: Boolean(cursor) }
}

/**
 * Slack App と、そのメールアドレスのユーザーの両方が参加している非公開チャンネルの ID。
 * Slack にユーザーがいない・権限が足りないときは、見せてよいと確かめられないため空にする
 */
async function sharedPrivateChannelIds(client: WebClient, email: string): Promise<Set<string>> {
  const ids = new Set<string>()
  try {
    const user = (await client.users.lookupByEmail({ email })).user?.id
    if (!user) return ids
    let cursor: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await client.users.conversations({
        user,
        types: 'private_channel',
        exclude_archived: true,
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      })
      for (const { id } of res.channels ?? []) if (id) ids.add(id)
      cursor = res.response_metadata?.next_cursor
      if (!cursor) break
    }
  } catch (err) {
    const code = slackErrorCode(err)
    if (code === 'users_not_found' || code === 'missing_scope') return new Set()
    throw new SlackChannelError('Slack で参加しているチャンネルを確認できませんでした。', 'SLACK_ERROR', { cause: err })
  }
  return ids
}

/** 一覧のうち、そのユーザーに見せてよいもの。非公開チャンネルは本人も参加しているものに限る */
export async function listSlackChannelsVisibleTo(
  email: string,
  options: { refresh?: boolean } = {},
): Promise<SlackChannelList> {
  const list = await listSlackChannels(options)
  const client = createClient()
  if (!client || !list.channels.some((channel) => channel.isPrivate)) return list
  const visible = await sharedPrivateChannelIds(client, email)
  return { ...list, channels: list.channels.filter((channel) => !channel.isPrivate || visible.has(channel.id)) }
}

const NOT_FOUND_MESSAGE = 'チャンネルが見つかりません。非公開チャンネルの場合は、先に Slack App を招待してください。'

/**
 * Slack App が通知先のチャンネルに送れる状態にする。参加していない公開チャンネルなら参加する。
 *
 * visibleTo を渡すと、そのメールアドレスのユーザーが参加していない非公開チャンネルを拒否する。
 * トークンや読み取りの権限がなく確かめられないときは、visibleTo があれば拒否し、なければ（admin）成功として扱う
 * （ID を直接入力する環境のため）
 */
export async function ensureSlackChannelJoined(
  channelId: string,
  { visibleTo }: { visibleTo?: string } = {},
): Promise<void> {
  const unverifiable = () => {
    if (!visibleTo) return
    throw new SlackChannelError(
      'Slack でチャンネルを確認できないため設定できません。admin に依頼してください。',
      'NOT_CONFIGURED',
    )
  }
  const client = createClient()
  if (!client) return unverifiable()

  let channel
  try {
    channel = (await client.conversations.info({ channel: channelId })).channel
  } catch (err) {
    const code = slackErrorCode(err)
    if (code === 'missing_scope') return unverifiable()
    if (code === 'channel_not_found') throw new SlackChannelError(NOT_FOUND_MESSAGE, 'INVALID_CHANNEL', { cause: err })
    throw new SlackChannelError('Slack でチャンネルを確認できませんでした。', 'SLACK_ERROR', { cause: err })
  }

  // 参加していない非公開チャンネルは、存在することも知らせない
  if (visibleTo && channel?.is_private !== false) {
    const visible = await sharedPrivateChannelIds(client, visibleTo)
    if (!visible.has(channelId)) throw new SlackChannelError(NOT_FOUND_MESSAGE, 'INVALID_CHANNEL')
  }
  if (channel?.is_archived) {
    throw new SlackChannelError('アーカイブされたチャンネルには通知できません。', 'INVALID_CHANNEL')
  }
  // Credential の名前が社外に見えないようにする
  if (channel && isExternallyShared(channel)) {
    throw new SlackChannelError('社外と共有しているチャンネルには通知できません。', 'INVALID_CHANNEL')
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
