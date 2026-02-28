import { App, ExpressReceiver } from '@slack/bolt'
import { config } from './config'
import { WebApiClient } from './client/web-api'
import { registerEnrichmentOpenModal } from './handlers/enrichment-open-modal'
import { registerEnrichmentSubmit } from './handlers/enrichment-submit'
import { registerEnrichmentNotOwner } from './handlers/enrichment-not-owner'
import { registerReassignOwnerSubmit } from './handlers/reassign-owner-submit'
import { registerRiskResolved } from './handlers/risk-resolved'
import { registerRiskSnooze } from './handlers/risk-snooze'

export function createApp() {
  const receiver = new ExpressReceiver({
    signingSecret: config.SLACK_SIGNING_SECRET,
  })

  const app = new App({
    token: config.SLACK_BOT_TOKEN,
    receiver,
  })

  const webApiClient = new WebApiClient(config.WEB_API_BASE_URL, config.INTERNAL_API_SECRET)

  // ヘルスチェック
  receiver.router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' })
  })

  // ハンドラ登録
  registerEnrichmentOpenModal(app, webApiClient)
  registerEnrichmentSubmit(app, webApiClient)
  registerEnrichmentNotOwner(app, webApiClient)
  registerReassignOwnerSubmit(app, webApiClient)
  registerRiskResolved(app, webApiClient)
  registerRiskSnooze(app, webApiClient)

  return { app, receiver, webApiClient }
}
