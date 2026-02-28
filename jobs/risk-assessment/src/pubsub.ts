import { PubSub } from '@google-cloud/pubsub'
import { PUBSUB_TOPICS, type RiskFlaggedMessage } from '@seiton/shared'

const projectId = process.env['PUBSUB_PROJECT_ID'] ?? 'seiton-local'

let pubsubClient: PubSub | null = null

function getPubSubClient(): PubSub {
  if (!pubsubClient) {
    pubsubClient = new PubSub({ projectId })
  }
  return pubsubClient
}

export async function publishRiskFlagged(
  message: RiskFlaggedMessage,
): Promise<void> {
  const client = getPubSubClient()
  const topic = client.topic(PUBSUB_TOPICS.RISK_FLAGGED)
  await topic.publishMessage({ json: message })
  console.log(
    `[risk-assessment] Published risk-flagged: riskId=${message.riskId}`,
  )
}
