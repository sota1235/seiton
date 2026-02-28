import type { Message } from '@google-cloud/pubsub'
import type { WebClient } from '@slack/web-api'
import type { RiskFlaggedMessage } from '@seiton/shared'
import type { WebApiClient } from '../client/web-api'
import { buildRiskNotificationBlocks } from '../views/risk-notification'

export function createRiskFlaggedHandler(
  webApiClient: WebApiClient,
  slackClient: WebClient,
  organizationId: string,
) {
  return async (message: Message): Promise<void> => {
    const data = JSON.parse(message.data.toString()) as RiskFlaggedMessage

    console.log(
      `[risk-flagged] Processing: riskId=${data.riskId}, inboxItemId=${data.inboxItemId}`,
    )

    const inboxItem = await webApiClient.getInboxItem(
      data.inboxItemId,
      organizationId,
    )

    const ownerSlackUserId = inboxItem.substance?.ownerSlackUserId
    if (!ownerSlackUserId) {
      console.log(
        `[risk-flagged] No ownerSlackUserId for inboxItem=${data.inboxItemId}, skipping DM`,
      )
      return
    }

    const blocks = buildRiskNotificationBlocks(inboxItem)

    await slackClient.chat.postMessage({
      channel: ownerSlackUserId,
      text: `⚠️ リスクが検知されました: ${inboxItem.title}`,
      blocks,
    })

    console.log(
      `[risk-flagged] Sent DM to ${ownerSlackUserId} for inboxItem=${data.inboxItemId}`,
    )
  }
}
