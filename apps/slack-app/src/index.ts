import { createApp } from './app'
import { config } from './config'

const { app } = createApp()

;(async () => {
  await app.start(config.PORT)
  console.log(`⚡ Slack app is running on port ${config.PORT}`)
})()
