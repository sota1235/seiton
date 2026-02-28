import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { buildReassignModal } from '../views/reassign-modal'

export function registerEnrichmentNotOwner(app: App, _webApiClient: WebApiClient) {
  app.action('enrichment_not_owner', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.actions[0]) return

    const action = body.actions[0]
    if (action.type !== 'button' || !action.value) return

    const { inboxItemId, locationId } = JSON.parse(action.value) as {
      inboxItemId: string
      locationId: string
    }

    // 転送先選択モーダルを表示
    const privateMetadata = JSON.stringify({ inboxItemId, locationId })

    await client.views.open({
      trigger_id: (body as { trigger_id: string }).trigger_id,
      view: buildReassignModal(privateMetadata),
    })
  })
}
