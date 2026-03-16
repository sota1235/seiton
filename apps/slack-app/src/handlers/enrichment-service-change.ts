import type { App } from '@slack/bolt'
import type { WebApiClient, LocationDetail, TeamItem } from '../client/web-api'
import { buildEnrichmentModal } from '../views/enrichment-modal'

export function registerEnrichmentServiceChange(app: App, webApiClient: WebApiClient) {
  app.action('service_select', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.view) return

    const action = body.actions[0]
    if (!action || action.type !== 'static_select') return

    const selectedServiceId = action.selected_option?.value
    if (!selectedServiceId) return

    const metadata = JSON.parse(body.view.private_metadata) as {
      locationId: string
      organizationId: string
      cachedLocationDetail?: LocationDetail
      cachedTeams?: TeamItem[]
    }

    // credentialOptions のみ再取得（locationDetail と teams はキャッシュを使用）
    const [locationDetail, teams, credentialOptions] = await (async () => {
      if (metadata.cachedLocationDetail && metadata.cachedTeams) {
        const options = await webApiClient.getCredentialOptions(metadata.organizationId)
        return [metadata.cachedLocationDetail, metadata.cachedTeams, options] as const
      }
      // キャッシュがない場合はフォールバック
      const [loc, teamsRes, options] = await Promise.all([
        webApiClient.getLocation(metadata.locationId, metadata.organizationId),
        webApiClient.getTeams(metadata.organizationId),
        webApiClient.getCredentialOptions(metadata.organizationId),
      ])
      return [loc, teamsRes.items, options] as const
    })()

    await client.views.update({
      view_id: body.view.id,
      hash: body.view.hash,
      view: buildEnrichmentModal(
        locationDetail,
        body.view.private_metadata,
        teams,
        credentialOptions.services,
        selectedServiceId,
      ),
    })
  })
}
