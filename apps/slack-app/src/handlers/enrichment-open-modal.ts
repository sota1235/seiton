import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { buildEnrichmentModal } from '../views/enrichment-modal'
import { parseEnrichmentActionValue } from './payload'
import { ALREADY_LINKED_MESSAGE, notifyHandlerError, type MessagePoster } from './error-notice'

/** Slack の上限。超えるとモーダルを開けない */
const MAX_PRIVATE_METADATA = 3000

export function registerEnrichmentOpenModal(app: App, webApiClient: WebApiClient) {
  app.action('enrichment_open_modal', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.actions[0]) return

    const action = body.actions[0]
    if (action.type !== 'button' || !action.value) return

    const payload = parseEnrichmentActionValue(action.value)
    if (!payload) {
      console.error('[slack-app] enrichment_open_modal: invalid action value:', action.value)
      return
    }

    const { locationId, inboxItemId } = payload

    try {
      const slackUserId = body.user.id
      const [locationDetail, teamsResponse, credentialOptions] = await Promise.all([
        webApiClient.getLocation(locationId, slackUserId),
        webApiClient.getTeams(slackUserId),
        webApiClient.getCredentialOptions(slackUserId),
      ])

      if (locationDetail.credential) {
        await client.chat.postMessage({ channel: slackUserId, text: ALREADY_LINKED_MESSAGE })
        return
      }

      const metadata = { locationId, inboxItemId }
      const withCache = JSON.stringify({
        ...metadata,
        cachedLocationDetail: locationDetail,
        cachedTeams: teamsResponse.items,
      })
      // 上限を超えるならキャッシュを載せない（サービスの変更時に取り直す）
      const privateMetadata =
        withCache.length <= MAX_PRIVATE_METADATA ? withCache : JSON.stringify(metadata)

      await client.views.open({
        trigger_id: (body as { trigger_id: string }).trigger_id,
        view: buildEnrichmentModal(
          locationDetail,
          privateMetadata,
          teamsResponse.items,
          credentialOptions.services,
        ),
      })
    } catch (error) {
      await notifyHandlerError({
        client: client as unknown as MessagePoster,
        slackUserId: body.user.id,
        context: 'enrichment_open_modal',
        error,
      })
    }
  })
}
