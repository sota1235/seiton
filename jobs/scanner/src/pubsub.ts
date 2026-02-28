import { PubSub } from '@google-cloud/pubsub'
import { PUBSUB_TOPICS, type NhiDetectedMessage } from '@seiton/shared'

const projectId = process.env['PUBSUB_PROJECT_ID'] ?? 'seiton-local'

let pubsubClient: PubSub | null = null

function getPubSubClient(): PubSub {
  if (!pubsubClient) {
    pubsubClient = new PubSub({ projectId })
  }
  return pubsubClient
}

export async function publishNhiDetected(
  message: NhiDetectedMessage,
): Promise<void> {
  const client = getPubSubClient()
  const topic = client.topic(PUBSUB_TOPICS.NHI_DETECTED)
  await topic.publishMessage({ json: message })
  console.log(
    `[scanner] Published nhi-detected: integrationId=${message.integrationId}, locations=${message.locationIds.length}`,
  )
}
