import {
  findCredentialDeadlines,
  listDeadlineDmRecipients,
  listSlackNotificationTargets,
  type CredentialDeadline,
  type CredentialDeadlineGroup,
  type CredentialDeadlineScope,
  type CredentialDeadlines,
  type DeadlinePeriod,
} from '@seiton/db'
import { describeError } from '@seiton/shared/describe-error'
import { isSlackMember, type SlackUserProfile } from '@seiton/shared/slack-member'

/** 種別ごとに Slack へ載せる件数。残りは件数だけを示し、Task 画面で確認してもらう */
export const MAX_ITEMS_PER_GROUP = 10

/** Slack の section は 3,000 文字まで。見出しと「ほか N 件」の分を空けておく */
const MAX_SECTION_LENGTH = 2_800

const SLACK_TIMEOUT_MS = 10_000

/** Cloud Scheduler が接続を切る（300 秒）前に終える。切られると Cloud Run の CPU が絞られ、途中で止まる */
const MAX_NOTIFY_MS = 270_000

const DAY_MS = 24 * 60 * 60 * 1000
const JST_OFFSET_MS = 9 * 60 * 60 * 1000

const CHANNEL_TITLE = '期限の対応が必要な Credential'

type SlackBlock = { type: 'header' | 'section' | 'context'; [key: string]: unknown }
export type SlackMessage = { text: string; blocks: SlackBlock[] }

/** mrkdwn の制御文字を無効にする（名前に <!channel> などが含まれていても、メンションやリンクにしない） */
function escapeMrkdwn(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

function formatItem(item: CredentialDeadline, webUrl: string | null): string {
  const type = `${item.serviceName} / ${item.keyTypeName}`
  const label = escapeMrkdwn(truncate(item.name ? `${item.name}（${type}）` : type, 120))
  // リンクの表示名に | があると、そこで区切られてしまう
  const title = webUrl
    ? `<${webUrl}/inventory/credentials/${item.credentialId}|${label.replaceAll('|', '¦')}>`
    : label
  return `• ${formatDate(item.deadline)}  ${title}`
}

function groupBlock(title: string, group: CredentialDeadlineGroup, webUrl: string | null): SlackBlock[] {
  if (group.total === 0) return []
  const lines: string[] = []
  let length = 0
  for (const item of group.items) {
    const line = formatItem(item, webUrl)
    length += line.length + 1
    if (length > MAX_SECTION_LENGTH) break
    lines.push(line)
  }
  const rest = group.total - lines.length
  if (rest > 0) lines.push(`ほか ${rest} 件`)
  return [{ type: 'section', text: { type: 'mrkdwn', text: `*${title}（${group.total} 件）*\n${lines.join('\n')}` } }]
}

/** 対象が 0 件なら null（送らない） */
export function buildDeadlineMessage(
  deadlines: CredentialDeadlines,
  webUrl: string | null,
  title: string = CHANNEL_TITLE,
): SlackMessage | null {
  const { expired, rotationDue, expiringSoon } = deadlines
  const total = expired.total + rotationDue.total + expiringSoon.total
  if (total === 0) return null

  return {
    text: `${escapeMrkdwn(title)}: 有効期限切れ ${expired.total} 件・ローテーション ${rotationDue.total} 件・期限が近い ${expiringSoon.total} 件`,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: title } },
      ...groupBlock('有効期限切れ', expired, webUrl),
      ...groupBlock('ローテーション', rotationDue, webUrl),
      ...groupBlock('期限が近い', expiringSoon, webUrl),
      ...(webUrl
        ? [{ type: 'context' as const, elements: [{ type: 'mrkdwn', text: `<${webUrl}/inbox|Task 画面で確認する>` }] }]
        : []),
    ],
  }
}

/** SEITON_WEB_URL からオリジンだけを取り出す。未設定・不正ならリンクを付けずに送る */
export function resolveWebUrl(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null
  } catch {
    return null
  }
}

class SlackApiError extends Error {
  constructor(readonly code: string) {
    super(`Slack API error: ${code}`)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** 呼び出しの上限に達したときだけ、待って 1 回やり直す（受け付けられていないため、二重には届かない） */
async function callSlack<T>(token: string, method: string, body: object | URLSearchParams, retry = true): Promise<T> {
  const isForm = body instanceof URLSearchParams
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': isForm ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8',
    },
    body: isForm ? body.toString() : JSON.stringify(body),
    signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
  })
  if (res.status === 429 && retry) {
    const seconds = Number(res.headers.get('retry-after')) || 1
    await sleep(Math.min(seconds, 60) * 1000)
    return callSlack(token, method, body, false)
  }
  if (!res.ok) throw new Error(`Slack API returned HTTP ${res.status}`)
  // Slack は失敗しても HTTP 200 を返し、本文の ok / error で知らせる
  const json = (await res.json()) as { ok: boolean; error?: string } & T
  if (!json.ok) throw new SlackApiError(json.error ?? 'unknown')
  return json
}

async function postMessage(token: string, channel: string, message: SlackMessage): Promise<void> {
  await callSlack(token, 'chat.postMessage', { channel, ...message, unfurl_links: false })
}

/** メールアドレスから、DM を送れる Slack のユーザーを引く。いなければ null */
async function findSlackUserId(token: string, workspaceId: string, email: string): Promise<string | null> {
  try {
    // users.lookupByEmail は JSON の本文を受け付けない
    const { user } = await callSlack<{ user: SlackUserProfile & { id: string } }>(
      token,
      'users.lookupByEmail',
      new URLSearchParams({ email }),
    )
    return isSlackMember(user, workspaceId) ? user.id : null
  } catch (err) {
    if (err instanceof SlackApiError && err.code === 'users_not_found') return null
    throw err
  }
}

/** DM に載せる範囲。月曜（日本時間）はすべて、ほかの日は期限が当日のものだけ */
export function dmDigest(now: Date): { title: string; period?: DeadlinePeriod } {
  const jst = new Date(now.getTime() + JST_OFFSET_MS)
  if (jst.getUTCDay() === 1) return { title: 'あなたが管理している Credential の期限' }
  const from = new Date(Math.floor(jst.getTime() / DAY_MS) * DAY_MS - JST_OFFSET_MS)
  return {
    title: 'あなたが管理している、今日が期限の Credential',
    period: { from, to: new Date(from.getTime() + DAY_MS) },
  }
}

/** noSlackAccount は、メールアドレスの一致する Slack のユーザーがいない（ゲストなどを含む）人の数 */
export type DirectMessageResult = { sent: number; empty: number; failed: number; noSlackAccount: number }

/** 期限の DM を有効にした組織で、管理者ごとに 1 通にまとめて送る */
async function notifyAdmins(
  token: string,
  webUrl: string | null,
  now: Date,
  deadlineAt: number,
): Promise<DirectMessageResult> {
  const result: DirectMessageResult = { sent: 0, empty: 0, failed: 0, noSlackAccount: 0 }
  const recipients = await listDeadlineDmRecipients()
  if (recipients.length === 0) return result

  const { title, period } = dmDigest(now)
  const { team_id: workspaceId } = await callSlack<{ team_id: string }>(token, 'auth.test', {})

  for (const [index, { organizationId, userId, email }] of recipients.entries()) {
    if (Date.now() > deadlineAt) {
      const rest = recipients.length - index
      result.failed += rest
      console.error(`[notify] Ran out of time; ${rest} direct message recipients were not processed`)
      break
    }
    // 1 人の失敗で、ほかの人への DM を止めない
    try {
      const deadlines = await findCredentialDeadlines(
        organizationId,
        { kind: 'user', userId },
        MAX_ITEMS_PER_GROUP,
        period,
      )
      const message = buildDeadlineMessage(deadlines, webUrl, title)
      if (!message) {
        result.empty++
        continue
      }
      const slackUserId = await findSlackUserId(token, workspaceId, email)
      if (!slackUserId) {
        result.noSlackAccount++
        continue
      }
      await postMessage(token, slackUserId, message)
      result.sent++
    } catch (err) {
      result.failed++
      console.error(`[notify] Failed to send a direct message — organization: ${organizationId}, user: ${userId}`, describeError(err))
    }
  }
  return result
}

/** sent / failed はメッセージの数、empty は対象がなく送らなかった通知先（組織・チーム）の数 */
export type NotifyResult = {
  sent: number
  empty: number
  failed: number
  skipped: boolean
  directMessages: DirectMessageResult
}

/**
 * 期限が近い・過ぎた Credential を、通知先ごとに 1 通にまとめて送る。
 * チームのチャンネルにはそのチームが管理するもの、組織のチャンネルには残りを送る。
 * 期限の DM を有効にした組織では、管理者にも送る
 */
export async function notifyDeadlines(
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): Promise<NotifyResult> {
  const deadlineAt = Date.now() + MAX_NOTIFY_MS
  const result: NotifyResult = {
    sent: 0,
    empty: 0,
    failed: 0,
    skipped: false,
    directMessages: { sent: 0, empty: 0, failed: 0, noSlackAccount: 0 },
  }
  const token = env['SLACK_BOT_TOKEN']
  if (!token) {
    console.warn('[notify] SLACK_BOT_TOKEN is not set; skipping')
    return { ...result, skipped: true }
  }
  const webUrl = resolveWebUrl(env['SEITON_WEB_URL'])

  const targets = await listSlackNotificationTargets()
  const routedTeamIds = (organizationId: string) =>
    targets.flatMap((target) => (target.organizationId === organizationId && target.team ? [target.team.id] : []))

  for (const { organizationId, team, channelIds } of targets) {
    // 1 件の失敗（チャンネルから外された等）で、他のチャンネルへの通知を止めない
    const recordFailure = (count: number, err: unknown) => {
      result.failed += count
      console.error(`[notify] Failed to notify — organization: ${organizationId}, team: ${team?.id ?? '-'}`, describeError(err))
    }

    let message: SlackMessage | null
    try {
      const scope: CredentialDeadlineScope = team
        ? { kind: 'team', teamId: team.id }
        : { kind: 'unrouted', routedTeamIds: routedTeamIds(organizationId) }
      const deadlines = await findCredentialDeadlines(organizationId, scope, MAX_ITEMS_PER_GROUP)
      message = buildDeadlineMessage(deadlines, webUrl, team ? `${CHANNEL_TITLE}（${team.name}）` : undefined)
    } catch (err) {
      recordFailure(channelIds.length, err)
      continue
    }
    if (!message) {
      result.empty++
      continue
    }

    for (const channelId of channelIds) {
      try {
        await postMessage(token, channelId, message)
        result.sent++
      } catch (err) {
        recordFailure(1, err)
      }
    }
  }

  try {
    result.directMessages = await notifyAdmins(token, webUrl, now, deadlineAt)
  } catch (err) {
    // チャンネルにはもう送っているので、全体を失敗にはしない
    result.directMessages.failed++
    console.error('[notify] Failed to send direct messages', describeError(err))
  }
  return result
}
