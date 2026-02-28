import type { KnownBlock } from '@slack/web-api'
import type { InboxItemDetail } from '../client/web-api'

const SEVERITY_EMOJI: Record<string, string> = {
  critical: '🔴',
  high: '🟠',
  medium: '🟡',
  low: '🟢',
}

export function buildRiskNotificationBlocks(
  item: InboxItemDetail,
): KnownBlock[] {
  const severityEmoji = SEVERITY_EMOJI[item.severity] ?? '⚠️'
  const actionValue = JSON.stringify({
    riskId: item.risk?.id ?? null,
    inboxItemId: item.id,
  })

  const blocks: KnownBlock[] = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: '⚠️ リスクが検知されました',
      },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: [
          `*重要度:* ${severityEmoji} ${item.severity}`,
          item.location
            ? `*対象:* \`${item.location.identifier}\``
            : null,
          item.location
            ? `*パス:* \`${item.location.path}\``
            : null,
          item.location
            ? `*インテグレーション:* ${item.location.integrationName ?? item.location.integrationType}`
            : null,
        ]
          .filter(Boolean)
          .join('\n'),
      },
    },
  ]

  if (item.risk?.policyDescription || item.description) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*内容:* ${item.risk?.policyDescription ?? item.description}`,
      },
    })
  }

  if (item.risk) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*ポリシー:* ${item.risk.policyName}`,
      },
    })
  }

  blocks.push(
    {
      type: 'divider',
    },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: {
            type: 'plain_text',
            text: '✅ 対応済みにする',
          },
          action_id: 'risk_resolved',
          style: 'primary',
          value: actionValue,
        },
        {
          type: 'button',
          text: {
            type: 'plain_text',
            text: '⏰ スヌーズ (7日)',
          },
          action_id: 'risk_snooze',
          value: actionValue,
        },
      ],
    },
  )

  return blocks
}
