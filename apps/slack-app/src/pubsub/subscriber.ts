import { PubSub, type Message } from '@google-cloud/pubsub'
import { config } from '../config'

export type MessageHandler = (message: Message) => Promise<void>

export function startSubscribers(
  handlers: Record<string, MessageHandler>,
): void {
  const pubsub = new PubSub({ projectId: config.PUBSUB_PROJECT_ID })

  for (const [subscriptionName, handler] of Object.entries(handlers)) {
    const subscription = pubsub.subscription(subscriptionName)

    subscription.on('message', async (message: Message) => {
      try {
        await handler(message)
        message.ack()
      } catch (err) {
        console.error(
          `[pubsub] Error handling message from ${subscriptionName}:`,
          err,
        )
        message.nack()
      }
    })

    console.log(`[pubsub] Subscribed to ${subscriptionName}`)
  }
}
