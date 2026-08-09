import type { App } from '@slack/bolt'
import { toManualPermissions, type ManualPermissions } from '@seiton/shared'
import type { WebApiClient } from '../client/web-api'

export function registerEnrichmentSubmit(app: App, webApiClient: WebApiClient) {
  app.view('enrichment_submit', async ({ ack, view, body, client }) => {
    await ack()

    const { locationId, organizationId } = JSON.parse(view.private_metadata) as {
      locationId: string
      organizationId: string
    }

    const values = view.state.values

    const serviceId = values['service']?.['service_select']?.selected_option?.value ?? ''
    const keyTypeId = values['key_type']?.['key_type_select']?.selected_option?.value ?? ''
    const purpose = values['purpose']?.['purpose_input']?.value ?? undefined
    // 権限欄は 1 行の自由入力だが、API / DB が受け取るのは jsonb オブジェクト
    const permissions = toManualPermissions(values['permissions']?.['permissions_input']?.value)
    const ownerTeamId = values['owner_team']?.['owner_team_select']?.selected_option?.value ?? undefined
    const sensitivityLevel = values['sensitivity']?.['sensitivity_select']?.selected_option?.value as
      | 'critical' | 'high' | 'medium' | 'low'
      | undefined

    const slackUserId = body.user.id

    const credential: {
      serviceId: string
      keyTypeId: string
      purpose?: string
      permissions?: ManualPermissions
      ownerTeamId?: string
      sensitivityLevel?: 'critical' | 'high' | 'medium' | 'low'
    } = { serviceId, keyTypeId }
    if (purpose) credential.purpose = purpose
    if (permissions) credential.permissions = permissions
    if (ownerTeamId) credential.ownerTeamId = ownerTeamId
    if (sensitivityLevel) credential.sensitivityLevel = sensitivityLevel

    const result = await webApiClient.submitEnrichment(
      { locationId, slackUserId, credential },
      organizationId,
    )

    // 元の DM に完了メッセージを送信
    const serviceName = result.credential.serviceName
    await client.chat.postMessage({
      channel: slackUserId,
      text: `\u2705 \`${serviceName}\` の情報が登録されました。ご協力ありがとうございます！`,
    })
  })
}
