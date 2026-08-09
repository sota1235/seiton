import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { config } from '../config'

export function registerReassignOwnerSubmit(app: App, webApiClient: WebApiClient) {
  app.view('reassign_owner_submit', async ({ ack, view, body, client }) => {
    await ack()

    const { inboxItemId, locationId } = JSON.parse(view.private_metadata) as {
      inboxItemId: string
      locationId: string
    }

    const values = view.state.values
    const targetUserId = values['target_user']?.['target_user_select']?.selected_user

    if (!targetUserId) return

    const organizationId = config.DEFAULT_ORGANIZATION_ID

    // DM 転送
    await webApiClient.sendDm(
      { inboxItemId, locationId, targetSlackUserId: targetUserId },
      organizationId,
    )

    // 元ユーザーに転送完了メッセージを送信
    await client.chat.postMessage({
      channel: body.user.id,
      text: '\u27a1\ufe0f \u4ed6\u306e\u62c5\u5f53\u8005\u306b\u78ba\u8a8d\u3092\u8ee2\u9001\u3057\u307e\u3057\u305f\u3002',
    })
  })
}
