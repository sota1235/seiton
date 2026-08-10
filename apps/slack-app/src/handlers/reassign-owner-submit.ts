import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { config } from '../config'
import { parseReassignModalMetadata } from './payload'
import { notifyHandlerError, type MessagePoster } from './error-notice'

export function registerReassignOwnerSubmit(app: App, webApiClient: WebApiClient) {
  app.view('reassign_owner_submit', async ({ ack, view, body, client }) => {
    await ack()

    const metadata = parseReassignModalMetadata(view.private_metadata)
    if (!metadata) {
      console.error(
        '[slack-app] reassign_owner_submit: invalid private_metadata:',
        view.private_metadata,
      )
      return
    }

    const values = view.state.values
    const targetUserId = values['target_user']?.['target_user_select']?.selected_user

    if (!targetUserId) return

    try {
      const organizationId = config.DEFAULT_ORGANIZATION_ID

      // DM 転送
      await webApiClient.sendDm(
        {
          inboxItemId: metadata.inboxItemId,
          locationId: metadata.locationId,
          targetSlackUserId: targetUserId,
        },
        organizationId,
      )

      // 元ユーザーに転送完了メッセージを送信
      await client.chat.postMessage({
        channel: body.user.id,
        text: '➡️ 他の担当者に確認を転送しました。',
      })
    } catch (error) {
      await notifyHandlerError({
        client: client as unknown as MessagePoster,
        slackUserId: body.user.id,
        context: 'reassign_owner_submit',
        error,
      })
    }
  })
}
