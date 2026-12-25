import type { View, KnownBlock } from '@slack/web-api'
import { escapeSlackMrkdwn, slackInlineCode } from '@seiton/shared'
import type { LocationDetail, TeamItem, CredentialServiceOption } from '../client/web-api'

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
  services: CredentialServiceOption[],
  selectedServiceId?: string,
): View {
  // 選択中のサービスのキータイプを取得
  const selectedService = selectedServiceId
    ? services.find((s) => s.id === selectedServiceId)
    : undefined

  const blocks: KnownBlock[] = [
    {
      type: 'section',
      // 識別子・パス・サービス名は外部サービスや利用者の入力から来る値。mrkdwn として
      // 解釈されないようエスケープし、素の URL 等の自動リンクも止める（verbatim）
      text: {
        type: 'mrkdwn',
        text: `*対象:* ${slackInlineCode(locationDetail.location.identifier)}\n*パス:* ${slackInlineCode(locationDetail.location.path)}\n*サービス:* ${escapeSlackMrkdwn(locationDetail.location.serviceName)}`,
        verbatim: true,
      },
    },
    {
      type: 'divider',
    },
    {
      type: 'input',
      block_id: 'service',
      dispatch_action: true,
      label: {
        type: 'plain_text',
        text: 'サービス',
      },
      element: {
        type: 'static_select',
        action_id: 'service_select',
        placeholder: {
          type: 'plain_text',
          text: 'サービスを選択',
        },
        options: services.map((svc) => ({
          text: { type: 'plain_text' as const, text: svc.name },
          value: svc.id,
        })),
        ...(selectedServiceId
          ? {
              initial_option: {
                text: { type: 'plain_text' as const, text: selectedService?.name ?? '' },
                value: selectedServiceId,
              },
            }
          : {}),
      },
    },
  ]

  // キータイプセレクト: サービスが選択されている場合のみ有効
  if (selectedService && selectedService.keyTypes.length > 0) {
    blocks.push({
      type: 'input',
      block_id: 'key_type',
      label: {
        type: 'plain_text',
        text: 'キータイプ',
      },
      element: {
        type: 'static_select',
        action_id: 'key_type_select',
        placeholder: {
          type: 'plain_text',
          text: 'キータイプを選択',
        },
        options: selectedService.keyTypes.map((kt) => ({
          text: { type: 'plain_text' as const, text: kt.name },
          value: kt.id,
        })),
      },
    })
  } else if (!selectedServiceId) {
    blocks.push({
      type: 'section',
      block_id: 'key_type_placeholder',
      text: {
        type: 'mrkdwn',
        text: '_サービスを選択するとキータイプが表示されます_',
      },
    })
  }

  blocks.push(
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
  )

  if (teams.length > 0) {
    blocks.push({
      type: 'input',
      block_id: 'owner_team',
      label: {
        type: 'plain_text',
        text: '管理チーム / オーナー',
      },
      element: {
        type: 'static_select',
        action_id: 'owner_team_select',
        placeholder: {
          type: 'plain_text',
          text: 'チームを選択',
        },
        options: teams.map((team) => ({
          text: { type: 'plain_text' as const, text: team.name },
          value: team.id,
        })),
      },
      optional: true,
    })
  }

  blocks.push({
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
  })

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
              text: `${slackInlineCode(loc.path)} (${escapeSlackMrkdwn(loc.serviceName)})`,
              verbatim: true,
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
