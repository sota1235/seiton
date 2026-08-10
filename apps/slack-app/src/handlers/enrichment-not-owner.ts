import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { buildReassignModal } from '../views/reassign-modal'
import { parseEnrichmentActionValue } from './payload'
import { notifyHandlerError, type MessagePoster } from './error-notice'

export function registerEnrichmentNotOwner(app: App, _webApiClient: WebApiClient) {
  app.action('enrichment_not_owner', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.actions[0]) return

    const action = body.actions[0]
    if (action.type !== 'button' || !action.value) return

    const payload = parseEnrichmentActionValue(action.value)
    if (!payload) {
      console.error('[slack-app] enrichment_not_owner: invalid action value:', action.value)
      return
    }

    const { inboxItemId, locationId } = payload

    try {
      // 転送先選択モーダルを表示
      const privateMetadata = JSON.stringify({ inboxItemId, locationId })

      await client.views.open({
        trigger_id: (body as { trigger_id: string }).trigger_id,
        view: buildReassignModal(privateMetadata),
      })
    } catch (error) {
      await notifyHandlerError({
        client: client as unknown as MessagePoster,
        slackUserId: body.user.id,
        context: 'enrichment_not_owner',
        error,
      })
    }
  })
}
