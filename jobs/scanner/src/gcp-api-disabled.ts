import type { ProjectsClient } from '@google-cloud/resource-manager'
import { mapWithConcurrency } from './concurrency'
import { logScannerError } from './scanner-error'

const SECRET_MANAGER_SERVICE = 'secretmanager.googleapis.com'

/** Resource Manager の読み取りはレート制限があるため、同時に問い合わせる数を抑える */
const PROJECT_LOOKUP_CONCURRENCY = 10

/**
 * Secret Manager API が無効というエラーなら、無効になっているプロジェクト（projects/...）を返す。
 * それ以外のエラー（権限不足・一時的な失敗など）は null。
 * reason / errorInfoMetadata は google-gax がエラーの詳細（google.rpc.ErrorInfo）から設定する
 */
export function getSecretManagerDisabledConsumer(err: unknown): string | null {
  if (typeof err !== 'object' || err === null) return null
  const { reason, errorInfoMetadata } = err as {
    reason?: unknown
    errorInfoMetadata?: { service?: unknown; consumer?: unknown }
  }
  if (reason !== 'SERVICE_DISABLED' || errorInfoMetadata?.service !== SECRET_MANAGER_SERVICE) return null
  return typeof errorInfoMetadata.consumer === 'string' ? errorInfoMetadata.consumer : null
}

/**
 * スキャン対象のプロジェクト自身で Secret Manager API が無効だと確認できたものだけを返す。
 *
 * API が無効なのは、接続用サービスアカウントが属する別のプロジェクトの場合もある。取り違えると
 * 全プロジェクトの Location を誤ってアーカイブするため、エラーが指すプロジェクトと必ず突き合わせる。
 * エラーは番号（projects/123）で指すことが多く、ID との対応を取得できなければ「確認できない」とみなす
 */
export async function confirmDisabledProjects(
  client: ProjectsClient,
  failures: { projectId: string; disabledConsumer: string | null }[],
): Promise<Set<string>> {
  const confirmed = await mapWithConcurrency(failures, PROJECT_LOOKUP_CONCURRENCY, async ({ projectId, disabledConsumer }) => {
    if (disabledConsumer === null) return null
    if (disabledConsumer === `projects/${projectId}`) return projectId
    try {
      const [project] = await client.getProject({ name: `projects/${projectId}` })
      return project.name === disabledConsumer ? projectId : null
    } catch (err) {
      logScannerError(`looking up project number for ${projectId}`, err)
      return null
    }
  })
  return new Set(confirmed.filter((projectId) => projectId !== null))
}
