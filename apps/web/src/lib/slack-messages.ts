import type { KnownBlock } from '@slack/web-api'
import type { InputRequestMessage } from '@seiton/db'

/** Slack の上限（3,000 文字）に収まり、読める長さに切る */
const MAX_VALUE_LENGTH = 300

/** 名前に含まれる記号を、メンションやリンクとして解釈させない */
export function escapeMrkdwn(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function truncate(text: string): string {
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text
}

/** 識別子やパスを、書式のない文字として見せる */
export function mrkdwnCode(text: string): string {
  return `\`${escapeMrkdwn(truncate(text).replaceAll('`', "'"))}\``
}

/** 通知や一覧に出る 1 行。ブロックを表示できない場所で使われる */
export function inputRequestFallbackText({ requesterName, locationName, identifier }: InputRequestMessage): string {
  return `${escapeMrkdwn(requesterName)} さんから、${mrkdwnCode(locationName ?? identifier)} の情報の入力を依頼されました`
}

/** 未紐付けの Location の情報の入力を依頼する DM */
export function buildInputRequestBlocks(message: InputRequestMessage, webUrl: string): KnownBlock[] {
  const { locationId, locationName, identifier, path, serviceName, typeName, requesterName } = message
  const value = JSON.stringify({ locationId })
  const button = (text: string, actionId: string) => ({
    type: 'button' as const,
    text: { type: 'plain_text' as const, text },
    action_id: actionId,
    value,
  })

  return [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*${escapeMrkdwn(requesterName)} さんからの依頼です*\nこのシークレットが何のキーか、教えてください。キーの値は入力しないでください。`,
      },
    },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*名前*\n${mrkdwnCode(locationName ?? identifier)}` },
        ...(locationName ? [{ type: 'mrkdwn' as const, text: `*識別子*\n${mrkdwnCode(identifier)}` }] : []),
        { type: 'mrkdwn', text: `*設置先*\n${escapeMrkdwn(truncate(`${serviceName} ${typeName}`))}` },
        ...(path ? [{ type: 'mrkdwn' as const, text: `*パス*\n${mrkdwnCode(path)}` }] : []),
      ],
    },
    {
      type: 'actions',
      elements: [
        { ...button('入力して回答する', 'enrichment_open_modal'), style: 'primary' },
        button('ほかの人に頼む', 'enrichment_not_owner'),
        button('わからない', 'input_request_decline'),
      ],
    },
    {
      type: 'context',
      elements: [
        { type: 'mrkdwn', text: `<${webUrl}/inventory/${encodeURIComponent(locationId)}|seiton で詳細を見る>` },
      ],
    },
  ]
}
