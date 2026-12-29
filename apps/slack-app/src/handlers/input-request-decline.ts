import type { App } from '@slack/bolt'
import type { WebApiClient } from '../client/web-api'
import { notifyHandlerError, type MessagePoster } from './error-notice'
import { parseInputRequestPayload } from './payload'

/** 依頼の DM の「わからない」。依頼した人には web が知らせる */
export function registerInputRequestDecline(app: App, webApiClient: WebApiClient) {
  app.action('input_request_decline', async ({ ack, body, client }) => {
    await ack()

    const action = body.type === 'block_actions' ? body.actions[0] : undefined
    if (action?.type !== 'button' || !action.value) return

    const payload = parseInputRequestPayload(action.value)
    if (!payload) {
      console.error('[slack-app] input_request_decline: invalid action value:', action.value)
      return
    }

    try {
      await webApiClient.declineInputRequest(payload.locationId, body.user.id)
      await client.chat.postMessage({
        channel: body.user.id,
        text: 'ありがとうございます。「わからない」と回答しました。',
      })
    } catch (error) {
      await notifyHandlerError({
        client: client as unknown as MessagePoster,
        slackUserId: body.user.id,
        context: 'input_request_decline',
        error,
      })
    }
  })
}
