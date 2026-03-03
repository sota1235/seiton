import type { View, KnownBlock } from '@slack/web-api'
import type { LocationDetail, TeamItem } from '../client/web-api'

const KEY_TYPE_OPTIONS = [
  { text: 'API Key', value: 'api_key' },
  { text: 'IAM Access Key', value: 'iam_access_key' },
  { text: 'Service Account Key', value: 'service_account_key' },
  { text: 'Webhook Secret', value: 'webhook_secret' },
  { text: 'Other', value: 'other' },
]

const SENSITIVITY_OPTIONS = [
  { text: 'Critical', value: 'critical', description: '漏洩時に重大なセキュリティインシデント' },
  { text: 'High', value: 'high', description: '本番環境に影響する可能性' },
  { text: 'Medium', value: 'medium', description: '限定的な影響' },
  { text: 'Low', value: 'low', description: '開発・テスト用途' },
]

export function buildEnrichmentModal(
  locationDetail: LocationDetail,
  privateMetadata: string,
  teams: TeamItem[],
): View {
  const blocks: KnownBlock[] = [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*対象:* \`${locationDetail.location.identifier}\`\n*パス:* \`${locationDetail.location.path}\`\n*インテグレーション:* ${locationDetail.location.integrationType}`,
      },
    },
    {
      type: 'divider',
    },
    {
      type: 'input',
      block_id: 'service_name',
      label: {
        type: 'plain_text',
        text: 'サービス名',
      },
      element: {
        type: 'plain_text_input',
        action_id: 'service_name_input',
        placeholder: {
          type: 'plain_text',
          text: '例: GitHub Actions CI/CD',
        },
      },
    },
    {
      type: 'input',
      block_id: 'key_type',
      label: {
        type: 'plain_text',
        text: '種別',
      },
      element: {
        type: 'static_select',
        action_id: 'key_type_select',
        options: KEY_TYPE_OPTIONS.map((opt) => ({
          text: { type: 'plain_text' as const, text: opt.text },
          value: opt.value,
        })),
      },
    },
    {
      type: 'input',
      block_id: 'purpose',
      label: {
        type: 'plain_text',
        text: '用途・目的',
      },
      element: {
        type: 'plain_text_input',
        action_id: 'purpose_input',
        multiline: true,
        placeholder: {
          type: 'plain_text',
          text: '例: CI/CD パイプラインから本番環境にデプロイするため',
        },
      },
      optional: true,
    },
    {
      type: 'input',
      block_id: 'permissions',
      label: {
        type: 'plain_text',
        text: '権限スコープ',
      },
      element: {
        type: 'plain_text_input',
        action_id: 'permissions_input',
        placeholder: {
          type: 'plain_text',
          text: '例: repo, write:packages',
        },
      },
      optional: true,
    },
    ...(teams.length > 0
      ? [
          {
            type: 'input' as const,
            block_id: 'owner_team',
            label: {
              type: 'plain_text' as const,
              text: '管理チーム / オーナー',
            },
            element: {
              type: 'static_select' as const,
              action_id: 'owner_team_select',
              placeholder: {
                type: 'plain_text' as const,
                text: 'チームを選択',
              },
              options: teams.map((team) => ({
                text: { type: 'plain_text' as const, text: team.name },
                value: team.id,
              })),
            },
            optional: true,
          },
        ]
      : []),
    {
      type: 'input',
      block_id: 'sensitivity',
      label: {
        type: 'plain_text',
        text: '機密性レベル',
      },
      element: {
        type: 'radio_buttons',
        action_id: 'sensitivity_select',
        options: SENSITIVITY_OPTIONS.map((opt) => ({
          text: { type: 'plain_text' as const, text: opt.text },
          description: { type: 'plain_text' as const, text: opt.description },
          value: opt.value,
        })),
        initial_option: {
          text: { type: 'plain_text', text: 'Medium' },
          description: { type: 'plain_text', text: '限定的な影響' },
          value: 'medium',
        },
      },
      optional: true,
    },
  ]

  // 同一 identifier の未リンク Location がある場合、チェックリストを追加
  if (locationDetail.unlinkedLocations.length > 0) {
    blocks.push(
      {
        type: 'divider',
      },
      {
        type: 'input',
        block_id: 'additional_locations',
        label: {
          type: 'plain_text',
          text: '同じ識別子の他の Location も一緒に紐付けますか？',
        },
        element: {
          type: 'checkboxes',
          action_id: 'additional_locations_select',
          options: locationDetail.unlinkedLocations.map((loc) => ({
            text: {
              type: 'mrkdwn' as const,
              text: `\`${loc.path}\` (${loc.integrationType})`,
            },
            value: loc.id,
          })),
        },
        optional: true,
      },
    )
  }

  return {
    type: 'modal',
    callback_id: 'enrichment_submit',
    title: {
      type: 'plain_text',
      text: 'NHI 情報登録',
    },
    submit: {
      type: 'plain_text',
      text: '登録する',
    },
    close: {
      type: 'plain_text',
      text: 'キャンセル',
    },
    private_metadata: privateMetadata,
    blocks,
  }
}
