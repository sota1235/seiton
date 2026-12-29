import {
  listLeaksToNotify,
  listSlackNotificationTargets,
  markLeaksNotified,
  type LeakToNotify,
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

/** 相乗りしている /drain の応答を遅らせすぎないための上限 */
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

/** チームのチャンネルにはそのチームが管理するもの、組織のチャンネルには残りを送る（期限の通知と同じ分け方） */
function leaksForTarget(leaks: LeakToNotify[], target: SlackNotificationTarget, routedTeamIds: Set<string>) {
  return leaks.filter(
    ({ organizationId, ownerTeamIds }) =>
      organizationId === target.organizationId &&
      (target.team ? ownerTeamIds.includes(target.team.id) : !ownerTeamIds.some((id) => routedTeamIds.has(id))),
  )
}

/** sent / failed はメッセージの数、noSlackAccount は対応する Slack のユーザーがいない管理者の数 */
export type LeakNotifyResult = { sent: number; failed: number; noSlackAccount: number }

/** 新しく見つかった漏洩を知らせる。どこかに届いたキーは、もう知らせない */
export async function notifyLeaks(env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<LeakNotifyResult> {
  const result: LeakNotifyResult = { sent: 0, failed: 0, noSlackAccount: 0 }
  const token = env['SLACK_BOT_TOKEN']
  if (!token) return result
  const leaks = await listLeaksToNotify(new Date(now.getTime() - NOTIFY_WINDOW_MS))
  if (leaks.length === 0) return result

  const stopAt = Date.now() + MAX_NOTIFY_MS
  const webUrl = resolveWebUrl(env['SEITON_WEB_URL'])

  /** 1 件の失敗で、ほかの宛先への通知を止めない */
  async function deliver(target: string, items: LeakToNotify[], title: string, findChannel: () => Promise<string | null>) {
    if (items.length === 0) return
    try {
      if (Date.now() > stopAt) throw new Error('Ran out of time')
      const channel = await findChannel()
      if (!channel) {
        result.noSlackAccount++
        return
      }
      await postMessage(token!, channel, buildLeakMessage(items, webUrl, title))
      result.sent++
    } catch (err) {
      result.failed++
      console.error(`[notify] Failed to notify leaks — organization: ${items[0]!.organizationId}, ${target}`, describeError(err))
      return
    }
    // 途中で止まっても二重に届きにくいよう、送るたびに記録する
    await markLeaksNotified(items[0]!.organizationId, items.map(({ identifier }) => identifier))
  }

  const targets = await listSlackNotificationTargets()
  const routedTeamIds = new Set(targets.flatMap(({ team }) => (team ? [team.id] : [])))
  for (const target of targets) {
    const title = target.team ? `${CHANNEL_TITLE}（${target.team.name}）` : CHANNEL_TITLE
    for (const channelId of target.channelIds) {
      await deliver(`channel: ${channelId}`, leaksForTarget(leaks, target, routedTeamIds), title, async () => channelId)
    }
  }

  // 組織ごとに別のユーザーなので、userId だけでまとめてよい
  const byAdmin = new Map<string, { email: string; items: LeakToNotify[] }>()
  for (const leak of leaks) {
    for (const { userId, email } of leak.admins) {
      const entry = byAdmin.get(userId) ?? { email, items: [] }
      entry.items.push(leak)
      byAdmin.set(userId, entry)
    }
  }
  let workspaceId: string | undefined
  for (const [userId, { email, items }] of byAdmin) {
    await deliver(`user: ${userId}`, items, DM_TITLE, async () => {
      workspaceId ??= (await callSlack<{ team_id: string }>(token, 'auth.test', {})).team_id
      return findSlackUserId(token, workspaceId, email)
    })
  }
  return result
}
