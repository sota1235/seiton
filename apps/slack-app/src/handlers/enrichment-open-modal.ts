import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { buildEnrichmentModal } from '../views/enrichment-modal'
import { config } from '../config'

export function registerEnrichmentOpenModal(app: App, webApiClient: WebApiClient) {
  app.action('enrichment_open_modal', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.actions[0]) return

    const action = body.actions[0]
    if (action.type !== 'button' || !action.value) return

    const { locationId, inboxItemId } = JSON.parse(action.value) as {
      locationId: string
      inboxItemId: string
    }

    const organizationId = config.DEFAULT_ORGANIZATION_ID
    const [locationDetail, teamsResponse, credentialOptions] = await Promise.all([
      webApiClient.getLocation(locationId, organizationId),
      webApiClient.getTeams(organizationId),
      webApiClient.getCredentialOptions(organizationId),
    ])

    const privateMetadata = JSON.stringify({
      locationId,
      inboxItemId,
      organizationId,
      cachedLocationDetail: locationDetail,
      cachedTeams: teamsResponse.items,
    })

    await client.views.open({
      trigger_id: (body as { trigger_id: string }).trigger_id,
      view: buildEnrichmentModal(
        locationDetail,
        privateMetadata,
        teamsResponse.items,
        credentialOptions.services,
      ),
    })
  })
}
