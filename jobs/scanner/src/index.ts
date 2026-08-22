import { createId } from '@paralleldrive/cuid2'
import { and, eq, sql } from 'drizzle-orm'
import {
  db,
  integrations,
  scanLogs,
  insertScanLogEntries,
  recoverStaleRunningScanLogs,
  cleanupOldScanLogs,
} from '@seiton/db'
import type { ScanLogTrigger } from '@seiton/db'
import { createScanLogCollector } from './scan-log-collector'
import { scanGitHubIntegration } from './github'
import { scanGCPIntegration } from './gcp'
import { scanAWSIntegration } from './aws'

export type RunScanOptions = {
  /** どう起動されたか。web からの手動実行は 'manual'、Cloud Run Jobs は 'scheduled' */
  trigger?: ScanLogTrigger
  /** 手動実行したユーザー ID。scheduled 実行は指定しない */
  triggeredBy?: string | null
}

/**
 * スキャンを実行し scan_logs / scan_log_entries に結果を記録する。
 *
 * @param integrationId  スキャン対象のインテグレーション ID
 * @param organizationId 所属する Organization ID
 * @param options        起動方法の記録（docs/spec-scan-logs.md）
 */
export async function runScan(
  integrationId: string,
  organizationId: string,
  options: RunScanOptions = {},
): Promise<void> {
  const startedAt = new Date()
  const logId = createId()

  // 前回異常終了で running のまま残った行を interrupted に回収してから開始する
  await recoverStaleRunningScanLogs({ organizationId, integrationId })

  // スキャン開始ログは進行状況の記録なのでトランザクション外で INSERT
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

    let result: { found: number; created: number; updated: number; deleted: number }

    if (integration.type === 'github') {
      result = await scanGitHubIntegration(integrationId, organizationId, collector)
    } else if (integration.type === 'gcp') {
      result = await scanGCPIntegration(integrationId, organizationId, collector)
    } else if (integration.type === 'aws') {
      result = await scanAWSIntegration(integrationId, organizationId, collector)
    } else {
      throw new Error(`Unsupported integration type: ${integration.type}`)
    }

    const finishedAt = new Date()
    // 完走したが警告があった場合は partial として区別する
    const status = collector.hasWarnings() ? 'partial' : 'success'

    // scan_logs 更新・entries 記録と integrations.lastScannedAt 更新をアトミックに
    await db.transaction(async (tx) => {
      await tx
        .update(scanLogs)
        .set({
          status,
          locationsFound: result.found,
          locationsNew: result.created,
          locationsUpdated: result.updated,
          locationsDeleted: result.deleted,
          finishedAt,
        })
        .where(eq(scanLogs.id, logId))

      await insertScanLogEntries(
        { scanLogId: logId, organizationId, entries: collector.drain() },
        tx,
      )

      await tx
        .update(integrations)
        .set({ lastScannedAt: finishedAt, updatedAt: finishedAt })
        .where(eq(integrations.id, integrationId))
    })

    console.log(
      `[scanner] Scan complete — found: ${result.found}, new: ${result.created}, updated: ${result.updated}, deleted: ${result.deleted}`,
    )

    // 保持期間（90 日）を超えた履歴の掃除。失敗してもスキャン結果の記録には影響させない
    try {
      await cleanupOldScanLogs({ organizationId, integrationId })
    } catch (cleanupErr) {
      console.warn('[scanner] Failed to clean up old scan logs:', cleanupErr)
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    console.error(`[scanner] Scan failed:`, err)
    collector.error(`スキャンが失敗しました: ${errorMessage}`)

    // scan_logs 更新・entries 記録と integrations.errorCount 更新をアトミックに
    await db.transaction(async (tx) => {
      await tx
        .update(scanLogs)
        .set({
          status: 'failed',
          errorMessage,
          finishedAt: new Date(),
        })
        .where(eq(scanLogs.id, logId))

      await insertScanLogEntries(
        { scanLogId: logId, organizationId, entries: collector.drain() },
        tx,
      )

      await tx
        .update(integrations)
        .set({
          errorCount: sql`${integrations.errorCount} + 1`,
          lastError: errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(integrations.id, integrationId))
    })

    throw err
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
