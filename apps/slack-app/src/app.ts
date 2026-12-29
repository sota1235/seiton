// Node.js v24 ESM: CJS named exports not detected via static import
// Default import resolves to module.exports at runtime
import bolt from '@slack/bolt'
type SlackBolt = typeof import('@slack/bolt')
const { App, ExpressReceiver } = bolt as unknown as SlackBolt
import { config } from './config'
import { WebApiClient } from './client/web-api'
import { registerEnrichmentOpenModal } from './handlers/enrichment-open-modal'
import { registerEnrichmentSubmit } from './handlers/enrichment-submit'
import { registerEnrichmentServiceChange } from './handlers/enrichment-service-change'
import { registerEnrichmentNotOwner } from './handlers/enrichment-not-owner'
import { registerInputRequestDecline } from './handlers/input-request-decline'
import { registerReassignOwnerSubmit } from './handlers/reassign-owner-submit'

/**
 * Slack からのリクエストを受けるパス。manifest.json の Request URL と、
 * セルフホスティングのガイドがこのパスを前提にしている（manifest.test.ts がずれを検出する）
 */
export const SLACK_EVENTS_PATH = '/slack/events'

export function createApp() {
  const receiver = new ExpressReceiver({
    signingSecret: config.SLACK_SIGNING_SECRET,
    endpoints: SLACK_EVENTS_PATH,
  })

  const app = new App({
    token: config.SLACK_BOT_TOKEN,
    receiver,
  })

  const webApiClient = new WebApiClient(
    config.WEB_API_BASE_URL,
    config.INTERNAL_API_SECRET,
    config.WEB_API_ID_TOKEN_AUDIENCE,
  )

  // ヘルスチェック
  receiver.router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' })
  })

  // ハンドラ登録
  registerEnrichmentOpenModal(app, webApiClient)
  registerEnrichmentSubmit(app, webApiClient)
  registerEnrichmentServiceChange(app, webApiClient)
  registerEnrichmentNotOwner(app, webApiClient)
  registerInputRequestDecline(app, webApiClient)
  registerReassignOwnerSubmit(app, webApiClient)

  return { app, receiver }
}
