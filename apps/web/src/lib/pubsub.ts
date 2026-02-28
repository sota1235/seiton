import { PubSub } from '@google-cloud/pubsub'
import { PUBSUB_TOPICS, type EnrichmentCompletedMessage } from '@seiton/shared'

const projectId = process.env['PUBSUB_PROJECT_ID'] ?? 'seiton-local'

let pubsubClient: PubSub | null = null

function getPubSubClient(): PubSub {
  if (!pubsubClient) {
    pubsubClient = new PubSub({ projectId })
  }
  return pubsubClient
}

export async function publishEnrichmentCompleted(
  message: EnrichmentCompletedMessage,
): Promise<void> {
  const client = getPubSubClient()
  const topic = client.topic(PUBSUB_TOPICS.ENRICHMENT_COMPLETED)
  await topic.publishMessage({ json: message })
  console.log(
    `[web] Published enrichment-completed: substanceId=${message.substanceId}`,
  )
}
