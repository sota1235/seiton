import type { View } from '@slack/web-api'

export function buildReassignModal(privateMetadata: string): View {
  return {
    type: 'modal',
    callback_id: 'reassign_owner_submit',
    title: {
      type: 'plain_text',
      text: 'ほかの人に頼む',
    },
    submit: {
      type: 'plain_text',
      text: '転送する',
    },
    close: {
      type: 'plain_text',
      text: 'キャンセル',
    },
    private_metadata: privateMetadata,
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: 'このシークレットに詳しい人を選んでください。同じ依頼が DM で届きます。送れるのは、あなたと同じ組織の seiton のメンバーだけです。',
        },
      },
      {
        type: 'input',
        block_id: 'target_user',
        label: {
          type: 'plain_text',
          text: '頼む相手',
        },
        element: {
          type: 'users_select',
          action_id: 'target_user_select',
          placeholder: {
            type: 'plain_text',
            text: 'ユーザーを選択',
          },
        },
      },
    ],
  }
}
