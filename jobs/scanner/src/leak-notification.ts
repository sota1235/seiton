import {
  listPendingLeaks,
  listSlackNotificationTargets,
  loadLeaksToNotify,
  markLeaksNotified,
  type LeakToNotify,
  type PendingLeaks,
  type SlackNotificationTarget,
} from '@seiton/db'
import { describeError } from '@seiton/shared/describe-error'
import {
  callSlack,
  escapeMrkdwn,
  findSlackUserId,
  link,
  listSection,
  postMessage,
  resolveWebUrl,
  truncate,
  type SlackMessage,
} from './slack'

/** 1 通に載せる件数。残りは件数だけを示し、Task 画面で確認してもらう */
const MAX_ITEMS = 10

/**
 * 見つかってから知らせるまでの猶予。送れなければ、この間は次の呼び出しでやり直す。
 * 過ぎたものは知らせない（通知先を設定した途端に、過去の漏洩がまとめて届くのを防ぐ）
 */
const NOTIFY_WINDOW_MS = 24 * 60 * 60 * 1000

/** 相乗りしている /drain の応答を遅らせすぎないよう、これを過ぎたら新しい組織には送り始めない */
const MAX_NOTIFY_MS = 120_000

const CHANNEL_TITLE = '漏洩したキーが見つかりました'
const DM_TITLE = 'あなたが管理している Credential の漏洩が見つかりました'

const STATE_LABELS: Record<LeakToNotify['state'], string> = {
  active: '',
  unregistered: '台帳になし',
  not_connected: '台帳と照合できません',
}

function formatLeak(leak: LeakToNotify, webUrl: string | null): string {
  const type = `${leak.serviceName} / ${leak.keyTypeName}`
  const label = truncate(`${leak.credential?.name ?? leak.identifier}（${type}）`, 120)
  const path = leak.credential ? `/inventory/credentials/${leak.credential.id}` : `/inbox/leaks/${leak.leakId}`
  const others = leak.placeCount > 1 ? `など ${leak.placeCount} か所` : ''
  return [
    `• ${link(webUrl && `${webUrl}${path}`, label)}`,
    STATE_LABELS[leak.state],
    // 名前は取り込む側が決められる。`evil.example/x` などがリンクにならないよう、コードとして表示する
    `\`${truncate(leak.repository, 80)}\`${others}`,
  ].filter(Boolean).join('  ')
}

export function buildLeakMessage(leaks: LeakToNotify[], webUrl: string | null, title: string): SlackMessage {
  const lines = leaks.slice(0, MAX_ITEMS).map((leak) => formatLeak(leak, webUrl))
  const guidance = 'ファイルから消しても Git の履歴に残ります。使っているキーなら、発行元で失効させてください。'
  return {
    text: `${escapeMrkdwn(title)}（${leaks.length} 件）`,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: title } },
      listSection('対応が必要なキー', lines, leaks.length),
      {
        type: 'context',
        elements: [
          { type: 'mrkdwn', text: webUrl ? `${guidance} <${webUrl}/inbox?tab=leaked|Task 画面で確認する>` : guidance },
        ],
      },
    ],
  }
}

/** sent / failed はメッセージの数、noSlackAccount は対応する Slack のユーザーがいない管理者の数 */
export type LeakNotifyResult = { sent: number; failed: number; noSlackAccount: number }

type Slack = { token: string; webUrl: string | null; getWorkspaceId: () => Promise<string> }

/**
 * 1 つの組織の漏洩を、すべての宛先に送ってから、どこかに届いたキーを記録する。
 * 送るたびに記録すると、途中で止まったときに残りの宛先へ二度と届かないため、最後にまとめる
 */
async function notifyOrganization(
  slack: Slack,
  pending: PendingLeaks,
  targets: SlackNotificationTarget[],
  result: LeakNotifyResult,
): Promise<void> {
  const { organizationId } = pending
  const leaks = await loadLeaksToNotify(pending)
  const delivered = new Set<string>()

  /** 1 つの宛先の失敗で、ほかの宛先への通知を止めない */
  async function deliver(target: string, items: LeakToNotify[], title: string, findChannel: () => Promise<string | null>) {
    if (items.length === 0) return
    try {
      const channel = await findChannel()
      if (!channel) {
        result.noSlackAccount++
        return
      }
      await postMessage(slack.token, channel, buildLeakMessage(items, slack.webUrl, title))
      result.sent++
      for (const { identifier } of items) delivered.add(identifier)
    } catch (err) {
      result.failed++
      console.error(`[notify] Failed to notify leaks — organization: ${organizationId}, ${target}`, describeError(err))
    }
  }

  // チームのチャンネルにはそのチームが管理するもの、組織のチャンネルには残りを送る（期限の通知と同じ分け方）
  const routedTeamIds = new Set(targets.flatMap(({ team }) => (team ? [team.id] : [])))
  for (const { team, channelIds } of targets) {
    const items = leaks.filter(({ ownerTeamIds }) =>
      team ? ownerTeamIds.includes(team.id) : !ownerTeamIds.some((id) => routedTeamIds.has(id)),
    )
    const title = team ? `${CHANNEL_TITLE}（${team.name}）` : CHANNEL_TITLE
    for (const channelId of channelIds) await deliver(`channel: ${channelId}`, items, title, async () => channelId)
  }

  const admins = new Map(leaks.flatMap((leak) => leak.admins.map(({ userId, email }) => [userId, email] as const)))
  for (const [userId, email] of admins) {
    const items = leaks.filter((leak) => leak.admins.some((admin) => admin.userId === userId))
    await deliver(`user: ${userId}`, items, DM_TITLE, async () =>
      findSlackUserId(slack.token, await slack.getWorkspaceId(), email),
    )
  }

  if (delivered.size > 0) await markLeaksNotified(organizationId, [...delivered])
}

/** 新しく見つかった漏洩を知らせる。どこかに届いたキーは、もう知らせない */
export async function notifyLeaks(env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<LeakNotifyResult> {
  const result: LeakNotifyResult = { sent: 0, failed: 0, noSlackAccount: 0 }
  const token = env['SLACK_BOT_TOKEN']
  if (!token) return result
  const pendingLeaks = await listPendingLeaks(new Date(now.getTime() - NOTIFY_WINDOW_MS))
  if (pendingLeaks.length === 0) return result

  const stopAt = Date.now() + MAX_NOTIFY_MS
  let workspaceId: string | undefined
  const slack: Slack = {
    token,
    webUrl: resolveWebUrl(env['SEITON_WEB_URL']),
    getWorkspaceId: async () =>
      (workspaceId ??= (await callSlack<{ team_id: string }>(token, 'auth.test', {})).team_id),
  }
  const targets = await listSlackNotificationTargets()

  for (const [index, pending] of pendingLeaks.entries()) {
    // 送り始めた組織は最後まで送る。始めていない組織は記録がないため、次の呼び出しで送られる
    if (Date.now() > stopAt) {
      console.warn(`[notify] Ran out of time; leaks of ${pendingLeaks.length - index} organizations are left for the next run`)
      break
    }
    try {
      const { organizationId } = pending
      await notifyOrganization(slack, pending, targets.filter((target) => target.organizationId === organizationId), result)
    } catch (err) {
      // 1 つの組織の失敗で、ほかの組織への通知を止めない
      result.failed++
      console.error(`[notify] Failed to notify leaks — organization: ${pending.organizationId}`, describeError(err))
    }
  }
  return result
}
