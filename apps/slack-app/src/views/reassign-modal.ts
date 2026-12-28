import type { View } from '@slack/web-api'

export function buildReassignModal(privateMetadata: string): View {
  return {
    type: 'modal',
    callback_id: 'reassign_owner_submit',
    title: {
      type: 'plain_text',
      text: '担当者変更',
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
          text: 'この NHI について詳しい担当者を選択してください。選択された方に Slack DM で確認が送られます。送れるのは、あなたと同じ組織の seiton のメンバーだけです。',
        },
      },
      {
        type: 'input',
        block_id: 'target_user',
        label: {
          type: 'plain_text',
          text: '転送先ユーザー',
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
