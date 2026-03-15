import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { buildEnrichmentModal } from '../views/enrichment-modal'

export function registerEnrichmentServiceChange(app: App, webApiClient: WebApiClient) {
  app.action('service_select', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.view) return

    const action = body.actions[0]
    if (!action || action.type !== 'static_select') return

    const selectedServiceId = action.selected_option?.value
    if (!selectedServiceId) return

    const { locationId, organizationId } = JSON.parse(body.view.private_metadata) as {
      locationId: string
      organizationId: string
    }

    const [locationDetail, teamsResponse, credentialOptions] = await Promise.all([
      webApiClient.getLocation(locationId, organizationId),
      webApiClient.getTeams(organizationId),
      webApiClient.getCredentialOptions(organizationId),
    ])

    await client.views.update({
      view_id: body.view.id,
      hash: body.view.hash,
      view: buildEnrichmentModal(
        locationDetail,
        body.view.private_metadata,
        teamsResponse.items,
        credentialOptions.services,
        selectedServiceId,
      ),
    })
  })
}
