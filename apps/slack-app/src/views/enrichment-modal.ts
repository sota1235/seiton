import type { View, KnownBlock } from '@slack/web-api'
import type { LocationDetail, TeamItem, CredentialServiceOption } from '../client/web-api'

const SENSITIVITY_OPTIONS = [
  { text: 'Critical', value: 'critical', description: '漏洩時に重大なセキュリティインシデント' },
  { text: 'High', value: 'high', description: '本番環境に影響する可能性' },
  { text: 'Medium', value: 'medium', description: '限定的な影響' },
  { text: 'Low', value: 'low', description: '開発・テスト用途' },
]

// Block Kit の上限。超えると、Slack はモーダルを開かずにエラーを返す
const MAX_CHECKBOXES = 10
const MAX_SELECT_OPTIONS = 100
const MAX_OPTION_TEXT = 75
/** 選択肢に出すサービス名の長さ。パスの分を残すために短くする */
const MAX_SERVICE_NAME = 25

/** 選択肢の文字。長いパスは、見分けやすい末尾を多めに残して途中を省く */
function locationOptionText(path: string, serviceName: string): string {
  const service = serviceName.length > MAX_SERVICE_NAME ? `${serviceName.slice(0, MAX_SERVICE_NAME - 1)}…` : serviceName
  const suffix = ` (${service})`
  const room = MAX_OPTION_TEXT - suffix.length
  if (path.length <= room) return `${path}${suffix}`
  const tail = Math.floor((room - 1) * 0.7)
  return `${path.slice(0, room - 1 - tail)}…${path.slice(-tail)}${suffix}`
}

/** 名前を付けた Location は、設置先と見比べられるよう識別子も添える */
function locationTitle({ name, identifier }: LocationDetail['location']): string {
  // 名前は自由入力なので、コードの区切りを壊したりリンクとして解釈されたりしないようにする
  const code = (text: string) =>
    `\`${text.replaceAll('`', "'").replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}\``
  return name ? `${code(name)}（${code(identifier)}）` : code(identifier)
}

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
      text: {
        type: 'mrkdwn',
        text: `*対象:* ${locationTitle(locationDetail.location)}\n*パス:* \`${locationDetail.location.path}\`\n*サービス:* ${locationDetail.location.serviceName}`,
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
  const candidates = locationDetail.unlinkedLocations
  if (candidates.length > 0) {
    const options = candidates.slice(0, MAX_SELECT_OPTIONS).map((loc) => ({
      text: { type: 'plain_text' as const, text: locationOptionText(loc.path, loc.serviceName) },
      value: loc.id,
    }))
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
        element:
          candidates.length <= MAX_CHECKBOXES
            ? { type: 'checkboxes', action_id: 'additional_locations_select', options }
            : {
                type: 'multi_static_select',
                action_id: 'additional_locations_select',
                placeholder: { type: 'plain_text', text: 'Location を選択' },
                options,
              },
        optional: true,
      },
    )
    if (candidates.length > MAX_SELECT_OPTIONS) {
      blocks.push({
        type: 'context',
        elements: [
          {
            type: 'plain_text',
            text: `ほかに ${candidates.length - MAX_SELECT_OPTIONS} 件あります。登録後に seiton の Inventory から紐付けてください`,
          },
        ],
      })
    }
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
