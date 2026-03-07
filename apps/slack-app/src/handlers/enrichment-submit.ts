import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'

export function registerEnrichmentSubmit(app: App, webApiClient: WebApiClient) {
  app.view('enrichment_submit', async ({ ack, view, body, client }) => {
    await ack()

    const { locationId, organizationId } = JSON.parse(view.private_metadata) as {
      locationId: string
      organizationId: string
    }

    const values = view.state.values

    const serviceName = values['service_name']?.['service_name_input']?.value ?? ''
    const keyType = values['key_type']?.['key_type_select']?.selected_option?.value ?? ''
    const purpose = values['purpose']?.['purpose_input']?.value ?? undefined
    const permissions = values['permissions']?.['permissions_input']?.value ?? undefined
    const ownerTeamId = values['owner_team']?.['owner_team_select']?.selected_option?.value ?? undefined
    const sensitivityLevel = values['sensitivity']?.['sensitivity_select']?.selected_option?.value as
      | 'critical' | 'high' | 'medium' | 'low'
      | undefined

    const slackUserId = body.user.id

    const credential: {
      serviceName: string
      keyType: string
      purpose?: string
      permissions?: string
      ownerTeamId?: string
      sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    } = { serviceName, keyType }
    if (purpose) credential.purpose = purpose
    if (permissions) credential.permissions = permissions
    if (ownerTeamId) credential.ownerTeamId = ownerTeamId
    if (sensitivityLevel) credential.sensitivityLevel = sensitivityLevel

    await webApiClient.submitEnrichment(
      { locationId, slackUserId, credential },
      organizationId,
    )

    // 元の DM に完了メッセージを送信
    await client.chat.postMessage({
      channel: slackUserId,
      text: `\u2705 \`${serviceName}\` \u306e\u60c5\u5831\u304c\u767b\u9332\u3055\u308c\u307e\u3057\u305f\u3002\u3054\u5354\u529b\u3042\u308a\u304c\u3068\u3046\u3054\u3056\u3044\u307e\u3059\uff01`,
    })
  })
}
