import type { KnownBlock } from '@slack/web-api'
import { escapeSlackMrkdwn, slackInlineCode } from '@seiton/shared'

export type EnrichmentDmBlocksParams = {
  locationIdentifier: string
  locationPath: string
  serviceName: string
  locationId: string
}

/**
 * enrichment 依頼 DM の本文。
 *
 * 識別子・パス・サービス名は外部サービスのスキャン結果や利用者の入力から来る値なので、
 * mrkdwn に埋め込む前に必ずエスケープする（bot の発言として偽装リンクやメンションを
 * 出させないため）。`verbatim: true` は、エスケープの対象にならない素の文字列
 * （URL・`#channel`・`@here` など）を Slack が自動でリンクやメンションに変換するのを止める。
 */
export function buildEnrichmentDmBlocks(params: EnrichmentDmBlocksParams): KnownBlock[] {
  const { locationIdentifier, locationPath, serviceName, locationId } = params
  // ボタンに預ける値。押されたときに slack-app が Location を引くための ID だけを持たせる
  const actionValue = JSON.stringify({ locationId })

  return [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: '🔑 NHI の情報登録をお願いします',
        emoji: true,
      },
    },
    {
      type: 'section',
      fields: [
        {
          type: 'mrkdwn',
          text: `*識別子:*\n${slackInlineCode(locationIdentifier)}`,
          verbatim: true,
        },
        {
          type: 'mrkdwn',
          text: `*パス:*\n${slackInlineCode(locationPath)}`,
          verbatim: true,
        },
        {
          type: 'mrkdwn',
          text: `*サービス:*\n${escapeSlackMrkdwn(serviceName)}`,
          verbatim: true,
        },
      ],
    },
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
            text: '✏️ 入力して回答する',
            emoji: true,
          },
          style: 'primary',
          action_id: 'enrichment_open_modal',
          value: actionValue,
        },
        {
          type: 'button',
          text: {
            type: 'plain_text',
            text: '❓ わからない / 担当者でない',
            emoji: true,
          },
          action_id: 'enrichment_not_owner',
          value: actionValue,
        },
      ],
    },
  ]
}
