import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { config } from '../config'

export function registerRiskSnooze(app: App, webApiClient: WebApiClient) {
  app.action('risk_snooze', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.actions[0]) return

    const action = body.actions[0]
    if (action.type !== 'button' || !action.value) return

    const { inboxItemId } = JSON.parse(action.value) as {
      riskId: string | null
      inboxItemId: string
    }

    const organizationId = config.DEFAULT_ORGANIZATION_ID

    try {
      await webApiClient.snoozeInboxItem(inboxItemId, organizationId)

      await client.chat.postMessage({
        channel: body.user.id,
        text: '⏰ リスクを7日間スヌーズしました',
      })
    } catch (err) {
      console.error('[risk_snooze] Failed to snooze inbox item:', err)
      await client.chat.postMessage({
        channel: body.user.id,
        text: '❌ スヌーズに失敗しました。しばらくしてからお試しください。',
      })
    }
  })
}
