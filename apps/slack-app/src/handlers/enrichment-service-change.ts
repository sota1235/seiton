import type { App } from '@slack/bolt'
import type { WebApiClient, LocationDetail, TeamItem } from '../client/web-api'
import { buildEnrichmentModal } from '../views/enrichment-modal'
import { notifyHandlerError, type MessagePoster } from './error-notice'

type ServiceChangeMetadata = {
  locationId: string
  organizationId: string
  cachedLocationDetail?: LocationDetail
  cachedTeams?: TeamItem[]
}

function parseMetadata(raw: string): ServiceChangeMetadata | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const obj = parsed as Record<string, unknown>
    if (typeof obj['locationId'] !== 'string' || typeof obj['organizationId'] !== 'string') {
      return null
    }
    return obj as unknown as ServiceChangeMetadata
  } catch {
    return null
  }
}

export function registerEnrichmentServiceChange(app: App, webApiClient: WebApiClient) {
  app.action('service_select', async ({ ack, body, client }) => {
    await ack()

    if (body.type !== 'block_actions' || !body.view) return

    const action = body.actions[0]
    if (!action || action.type !== 'static_select') return

    const selectedServiceId = action.selected_option?.value
    if (!selectedServiceId) return

    const view = body.view
    const metadata = parseMetadata(view.private_metadata)
    if (!metadata) {
      console.error('[slack-app] service_select: invalid private_metadata:', view.private_metadata)
      return
    }

    try {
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
        view_id: view.id,
        hash: view.hash,
        view: buildEnrichmentModal(
          locationDetail,
          view.private_metadata,
          teams,
          credentialOptions.services,
          selectedServiceId,
        ),
      })
    } catch (error) {
      await notifyHandlerError({
        client: client as unknown as MessagePoster,
        slackUserId: body.user.id,
        context: 'service_select',
        error,
      })
    }
  })
}
