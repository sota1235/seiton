import {
  findCredentialDeadlines,
  listSlackNotificationTargets,
  type CredentialDeadline,
  type CredentialDeadlineGroup,
  type CredentialDeadlineScope,
  type CredentialDeadlines,
} from '@seiton/db'
import { describeError } from '@seiton/shared/describe-error'

/** 種別ごとに Slack へ載せる件数。残りは件数だけを示し、Task 画面で確認してもらう */
export const MAX_ITEMS_PER_GROUP = 10

/** Slack の section は 3,000 文字まで。見出しと「ほか N 件」の分を空けておく */
const MAX_SECTION_LENGTH = 2_800

const SLACK_TIMEOUT_MS = 10_000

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
  teamName: string | null = null,
): SlackMessage | null {
  const { expired, rotationDue, expiringSoon } = deadlines
  const total = expired.total + rotationDue.total + expiringSoon.total
  if (total === 0) return null

  const title = `期限の対応が必要な Credential${teamName ? `（${teamName}）` : ''}`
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

async function postMessage(token: string, channel: string, message: SlackMessage): Promise<void> {
  const res = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ channel, ...message, unfurl_links: false }),
    signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Slack API returned HTTP ${res.status}`)
  // Slack は失敗しても HTTP 200 を返し、本文の ok / error で知らせる
  const body = (await res.json()) as { ok: boolean; error?: string }
  if (!body.ok) throw new Error(`Slack API error: ${body.error ?? 'unknown'}`)
}

/** sent / failed はメッセージの数、empty は対象がなく送らなかった通知先（組織・チーム）の数 */
export type NotifyResult = { sent: number; empty: number; failed: number; skipped: boolean }

/**
 * 期限が近い・過ぎた Credential を、通知先ごとに 1 通にまとめて送る。
 * チームのチャンネルにはそのチームが管理するもの、組織のチャンネルには残りを送る
 */
export async function notifyDeadlines(env: NodeJS.ProcessEnv = process.env): Promise<NotifyResult> {
  const result: NotifyResult = { sent: 0, empty: 0, failed: 0, skipped: false }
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
      message = buildDeadlineMessage(deadlines, webUrl, team?.name)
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
  return result
}
