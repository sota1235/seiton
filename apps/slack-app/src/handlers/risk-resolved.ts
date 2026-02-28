import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { config } from '../config'

export function registerRiskResolved(app: App, webApiClient: WebApiClient) {
  app.action('risk_resolved', async ({ ack, body, client }) => {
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
      await webApiClient.resolveInboxItem(inboxItemId, organizationId)

      await client.chat.postMessage({
        channel: body.user.id,
        text: '✅ リスクを対応済みにしました',
      })
    } catch (err) {
      console.error('[risk_resolved] Failed to resolve inbox item:', err)
      await client.chat.postMessage({
        channel: body.user.id,
        text: '❌ 対応済みへの更新に失敗しました。しばらくしてからお試しください。',
      })
    }
  })
}
