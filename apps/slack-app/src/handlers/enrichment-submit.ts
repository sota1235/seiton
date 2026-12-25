import type { App } from '@slack/bolt'
import { slackInlineCode, toManualPermissions, type ManualPermissions } from '@seiton/shared'
import type { WebApiClient } from '../client/web-api'
import { parseEnrichmentModalMetadata } from './payload'
import { notifyHandlerError, type MessagePoster } from './error-notice'

export function registerEnrichmentSubmit(app: App, webApiClient: WebApiClient) {
  app.view('enrichment_submit', async ({ ack, view, body, client }) => {
    await ack()

    const slackUserId = body.user.id

    const metadata = parseEnrichmentModalMetadata(view.private_metadata)
    if (!metadata) {
      console.error(
        '[slack-app] enrichment_submit: invalid private_metadata:',
        view.private_metadata,
      )
      return
    }

    const { locationId } = metadata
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

    try {
      const result = await webApiClient.submitEnrichment({ locationId, slackUserId, credential })

      // 元の DM に完了メッセージを送信。
      // サービス名は利用者が自由に付けられる値なので、mrkdwn として解釈されないようエスケープする
      const serviceName = result.credential.serviceName
      await client.chat.postMessage({
        channel: slackUserId,
        text: `✅ ${slackInlineCode(serviceName)} の情報が登録されました。ご協力ありがとうございます！`,
      })
    } catch (error) {
      await notifyHandlerError({
        client: client as unknown as MessagePoster,
        slackUserId,
        context: 'enrichment_submit',
        error,
      })
    }
  })
}
