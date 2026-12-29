import { createId } from '@paralleldrive/cuid2'
import { and, eq, sql } from 'drizzle-orm'
import { SCAN_LOG_MESSAGE_MAX_LENGTH } from '@seiton/shared'
import { describeError } from '@seiton/shared/describe-error'
import type { ScannableIntegrationType, ScanLogTrigger } from '@seiton/shared'
import {
  db,
  integrations,
  scanLogs,
  insertScanLogEntries,
  recoverStaleRunningScanLogs,
  cleanupOldScanLogs,
} from '@seiton/db'
import { rejectOnAbort } from './abort'
import { createScanLogCollector, type ScanLogCollector } from './scan-log-collector'
import type { ScanResult } from './scan-helpers'
import { scanGitHubIntegration } from './github'
import { scanGCPIntegration } from './gcp'
import { scanCloudflareIntegration } from './cloudflare'
import { scanAWSIntegration } from './aws'
import { scanOnePasswordIntegration } from './onepassword'
import { scanAnthropicIntegration } from './anthropic'
import { scanOpenAIIntegration } from './openai'
import { scanDevinIntegration } from './devin'

type Scanner = (integrationId: string, organizationId: string, collector: ScanLogCollector) => Promise<ScanResult>

// Record で網羅することで、インテグレーション種別を追加した際のスキャナ登録漏れをコンパイルエラーにする
const SCANNERS: Record<ScannableIntegrationType, Scanner> = {
  github: scanGitHubIntegration,
  gcp: scanGCPIntegration,
  cloudflare: scanCloudflareIntegration,
  aws: scanAWSIntegration,
  onepassword: scanOnePasswordIntegration,
  anthropic: scanAnthropicIntegration,
  openai: scanOpenAIIntegration,
  devin: scanDevinIntegration,
}

export type RunScanOptions = {
  /** どう起動されたか。web からの手動実行は 'manual'、定期スキャンは 'scheduled' */
  trigger?: ScanLogTrigger
  /** 手動実行したユーザー ID。scheduled 実行は指定しない */
  triggeredBy?: string | null
  /**
   * ジョブ投入時に作成済みの scan_logs 行を引き継ぐ場合に指定
   * （docs/specs/spec-scan-async-execution.md）。`queued` の行を `running` に
   * 遷移させる（新規 INSERT しない）。trigger / triggeredBy は投入時に
   * 記録済みのため上書きしない
   */
  scanLogId?: string
  /**
   * 中断の合図（scanner がジョブの時間上限で abort する）。abort されるとスキャナの完了を
   * 待たずに、signal.reason を原因とする失敗として scan_logs に記録して reject する。
   * スキャナの処理自体は止められないため、呼び出し側はプロセスを再起動して止めること
   */
  signal?: AbortSignal
}

/**
 * スキャンを実行し scan_logs / scan_log_entries に結果を記録する。
 *
 * @param integrationId  スキャン対象のインテグレーション ID
 * @param organizationId 所属する Organization ID
 * @param options        起動方法の記録（docs/specs/spec-scan-logs.md）・引き継ぐ scan_logs 行
 */
export async function runScan(
  integrationId: string,
  organizationId: string,
  options: RunScanOptions = {},
): Promise<void> {
  const startedAt = new Date()
  const logId = options.scanLogId ?? createId()

  // 前回異常終了で running のまま残った行を interrupted に回収してから開始する
  await recoverStaleRunningScanLogs({ organizationId, integrationId })

  // スキャン開始ログは進行状況の記録なのでトランザクション外で書き込む
  if (options.scanLogId) {
    // キュー経由: 投入時に作成された queued の行を running へ。リトライ時は
    // failed に落ちた同じ行を再び running に戻す（最終試行の結果が残る）
    await db
      .update(scanLogs)
      .set({ status: 'running', startedAt, errorMessage: null, finishedAt: null })
      .where(eq(scanLogs.id, logId))
  } else {
    await db.insert(scanLogs).values({
      id: logId,
      organizationId,
      integrationId,
      status: 'running',
      trigger: options.trigger ?? 'scheduled',
      triggeredBy: options.triggeredBy ?? null,
      locationsFound: 0,
      locationsNew: 0,
      locationsUpdated: 0,
      locationsDeleted: 0,
      startedAt,
    })
  }

  const collector = createScanLogCollector()

  try {
    const integration = await db.query.integrations.findFirst({
      where: and(
        eq(integrations.id, integrationId),
        eq(integrations.organizationId, organizationId),
      ),
    })

    if (!integration) {
      throw new Error(`Integration ${integrationId} not found`)
    }

    // 切断済みインテグレーションは走らせない（切断前に投入された stale なジョブへの防御。
    // 走らせるとアーカイブ済み Location を復活させてしまう）
    if (integration.status === 'disconnected') {
      throw new Error(`Integration ${integrationId} is disconnected`)
    }

    if (!Object.hasOwn(SCANNERS, integration.type)) {
      throw new Error(`Unsupported integration type: ${integration.type}`)
    }
    // 既に中断されていたらスキャナを起動しない（起動すると止められない処理が残る）
    options.signal?.throwIfAborted()
    const result = await rejectOnAbort(
      SCANNERS[integration.type as ScannableIntegrationType](integrationId, organizationId, collector),
      options.signal,
    )

    const finishedAt = new Date()
    // 完走したが警告があった場合は partial として区別する
    const status = collector.hasWarnings() ? 'partial' : 'success'

    // scan_logs 更新と integrations.lastScannedAt 更新をアトミックに
    await db.transaction(async (tx) => {
      await tx
        .update(scanLogs)
        .set({
          status,
          locationsFound: result.found,
          locationsNew: result.created,
          locationsUpdated: result.updated,
          locationsDeleted: result.deleted,
          summary: result.summary ?? null,
          finishedAt,
        })
        .where(eq(scanLogs.id, logId))

      await tx
        .update(integrations)
        .set({ lastScannedAt: finishedAt, updatedAt: finishedAt })
        .where(eq(integrations.id, integrationId))
    })

    // entries は明細の補足情報。記録に失敗しても、完了済みのスキャン結果を
    // failed に巻き戻さないようトランザクションの外で best-effort に INSERT する
    await insertScanLogEntriesBestEffort(logId, organizationId, collector.drain())

    console.log(
      `[scanner] Scan complete — found: ${result.found}, new: ${result.created}, updated: ${result.updated}, deleted: ${result.deleted}`,
    )

    // 保持期間（90 日）を超えた履歴の掃除。失敗してもスキャン結果の記録には影響させない
    try {
      await cleanupOldScanLogs({ organizationId, integrationId })
    } catch (cleanupErr) {
      console.warn('[scanner] Failed to clean up old scan logs:', describeError(cleanupErr))
    }
  } catch (err) {
    const rawErrorMessage = err instanceof Error ? err.message : String(err)
    // scan_logs.error_message / integrations.last_error は varchar(2000)。
    // 長大なエラー（プロジェクト一覧を含む等）で失敗記録自体が落ちないよう切り詰める
    const errorMessage = rawErrorMessage.slice(0, SCAN_LOG_MESSAGE_MAX_LENGTH)
    console.error(`[scanner] Scan failed:`, describeError(err))
    collector.error(`スキャンが失敗しました: ${rawErrorMessage}`)

    // scan_logs 更新と integrations.errorCount 更新をアトミックに
    await db.transaction(async (tx) => {
      await tx
        .update(scanLogs)
        .set({
          status: 'failed',
          errorMessage,
          finishedAt: new Date(),
        })
        .where(eq(scanLogs.id, logId))

      await tx
        .update(integrations)
        .set({
          errorCount: sql`${integrations.errorCount} + 1`,
          lastError: errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(integrations.id, integrationId))
    })

    await insertScanLogEntriesBestEffort(logId, organizationId, collector.drain())

    throw err
  }
}

/**
 * entries の INSERT はスキャン結果本体（scan_logs のステータス）より優先度が低いため、
 * 失敗してもスキャンの成否に影響させない。
 */
async function insertScanLogEntriesBestEffort(
  scanLogId: string,
  organizationId: string,
  entries: Parameters<typeof insertScanLogEntries>[0]['entries'],
): Promise<void> {
  try {
    await insertScanLogEntries({ scanLogId, organizationId, entries })
  } catch (err) {
    console.warn('[scanner] Failed to record scan log entries:', describeError(err))
  }
}

// CLI エントリーポイント: INTEGRATION_ID と ORGANIZATION_ID を環境変数から取得
if (process.env['INTEGRATION_ID'] && process.env['ORGANIZATION_ID']) {
  const integrationId = process.env['INTEGRATION_ID']
  const organizationId = process.env['ORGANIZATION_ID']

  runScan(integrationId, organizationId, { trigger: 'scheduled' })
    .then(() => process.exit(0))
    .catch(() => process.exit(1))
}
