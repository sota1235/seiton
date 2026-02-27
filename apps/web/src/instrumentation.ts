import { syncGitHubIntegration } from '@seiton/db'

export async function register() {
  // デフォルトの organizationId は環境変数から取得
  // マルチテナント対応時は全 organization に対して実行する設計に変更する
  const organizationId = process.env['DEFAULT_ORGANIZATION_ID']
  if (organizationId) {
    try {
      await syncGitHubIntegration(organizationId)
      console.log('[web] GitHub integration sync completed')
    } catch (err) {
      console.error('[web] GitHub integration sync failed:', err)
    }
  }
}
