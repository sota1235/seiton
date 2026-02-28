import { createApp } from './app'
import { config } from './config'
import { startSubscribers } from './pubsub/subscriber'
import { createRiskFlaggedHandler } from './pubsub/risk-flagged-handler'

const { app, webApiClient } = createApp()

;(async () => {
  await app.start(config.PORT)
  console.log(`⚡ Slack app is running on port ${config.PORT}`)

  startSubscribers({
    [config.PUBSUB_SUBSCRIPTION_RISK_FLAGGED]: createRiskFlaggedHandler(
      webApiClient,
      app.client,
      config.DEFAULT_ORGANIZATION_ID,
    ),
  })
})()
