import type { KnownBlock } from '@slack/web-api'

export type EnrichmentDmBlocksParams = {
  locationIdentifier: string
  locationPath: string
  integrationType: string
  inboxItemId: string
  locationId: string
}

export function buildEnrichmentDmBlocks(params: EnrichmentDmBlocksParams): KnownBlock[] {
  const { locationIdentifier, locationPath, integrationType, inboxItemId, locationId } = params
  const actionValue = JSON.stringify({ inboxItemId, locationId })

  return [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: '\ud83d\udd11 NHI \u306e\u60c5\u5831\u767b\u9332\u3092\u304a\u9858\u3044\u3057\u307e\u3059',
        emoji: true,
      },
    },
    {
      type: 'section',
      fields: [
        {
          type: 'mrkdwn',
          text: `*\u8b58\u5225\u5b50:*\n\`${locationIdentifier}\``,
        },
        {
          type: 'mrkdwn',
          text: `*\u30d1\u30b9:*\n\`${locationPath}\``,
        },
        {
          type: 'mrkdwn',
          text: `*\u30a4\u30f3\u30c6\u30b0\u30ec\u30fc\u30b7\u30e7\u30f3:*\n${integrationType}`,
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
            text: '\u270f\ufe0f \u5165\u529b\u3057\u3066\u56de\u7b54\u3059\u308b',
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
            text: '\u2753 \u308f\u304b\u3089\u306a\u3044 / \u62c5\u5f53\u8005\u3067\u306a\u3044',
            emoji: true,
          },
          action_id: 'enrichment_not_owner',
          value: actionValue,
        },
      ],
    },
  ]
}
