import type { App } from '@slack/bolt'
import { containsSecretValue, toManualPermissions, type ManualPermissions } from '@seiton/shared'
import type { WebApiClient } from '../client/web-api'
import { parseEnrichmentModalMetadata } from './payload'
import { notifyHandlerError, type MessagePoster } from './error-notice'

const SECRET_INPUT_ERROR =
  'キーやトークンの値とみられる文字列が入っています。値を消してから送信してください'

export function registerEnrichmentSubmit(app: App, webApiClient: WebApiClient) {
  app.view('enrichment_submit', async ({ ack, view, body, client }) => {
    const values = view.state.values

    // 値が紛れていれば、モーダルを閉じずに該当の欄へエラーを出す（web 側でも拒否される）
    const errors: Record<string, string> = {}
    for (const [blockId, actionId] of [['purpose', 'purpose_input'], ['permissions', 'permissions_input']] as const) {
      if (containsSecretValue(values[blockId]?.[actionId]?.value ?? '')) errors[blockId] = SECRET_INPUT_ERROR
    }
    if (Object.keys(errors).length > 0) {
      await ack({ response_action: 'errors', errors })
      return
    }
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

    const { locationId, organizationId } = metadata

    const serviceId = values['service']?.['service_select']?.selected_option?.value ?? ''
    const keyTypeId = values['key_type']?.['key_type_select']?.selected_option?.value ?? ''
    const purpose = values['purpose']?.['purpose_input']?.value ?? undefined
    // 権限欄は 1 行の自由入力だが、API / DB が受け取るのは jsonb オブジェクト
    const permissions = toManualPermissions(values['permissions']?.['permissions_input']?.value)
    const ownerTeamId = values['owner_team']?.['owner_team_select']?.selected_option?.value ?? undefined
    const sensitivityLevel = values['sensitivity']?.['sensitivity_select']?.selected_option?.value as
      | 'critical' | 'high' | 'medium' | 'low'
      | undefined

    const additionalLocationIds = (
      values['additional_locations']?.['additional_locations_select']?.selected_options ?? []
    ).map((option) => option.value)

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
      const result = await webApiClient.submitEnrichment(
        { locationId, additionalLocationIds, slackUserId, credential },
        organizationId,
      )

      // 元の DM に完了メッセージを送信
      const serviceName = result.credential.serviceName
      await client.chat.postMessage({
        channel: slackUserId,
        text: `✅ \`${serviceName}\` の情報が登録されました。ご協力ありがとうございます！`,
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
