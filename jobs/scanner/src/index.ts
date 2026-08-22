import { createId } from '@paralleldrive/cuid2'
import { and, eq, sql } from 'drizzle-orm'
import { db, integrations, scanLogs } from '@seiton/db'
import { scanGitHubIntegration } from './github'
import { scanGCPIntegration } from './gcp'
import { scanCloudflareIntegration } from './cloudflare'
import { scanAWSIntegration } from './aws'

/**
 * スキャンを実行し scan_logs に結果を記録する。
 *
 * @param integrationId  スキャン対象のインテグレーション ID
 * @param organizationId 所属する Organization ID
 * @param options.scanLogId ジョブ投入時に作成済みの scan_logs 行を引き継ぐ場合に指定。
 *                          `queued` の行を `running` に遷移させる（新規 INSERT しない）
 */
export async function runScan(
  integrationId: string,
  organizationId: string,
  options?: { scanLogId?: string },
): Promise<void> {
  const startedAt = new Date()
  const logId = options?.scanLogId ?? createId()

  // スキャン開始ログは進行状況の記録なのでトランザクション外で書き込む
  if (options?.scanLogId) {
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
      locationsFound: 0,
      locationsNew: 0,
      locationsUpdated: 0,
      locationsDeleted: 0,
      startedAt,
    })
  }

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
      result = await scanGitHubIntegration(integrationId, organizationId)
    } else if (integration.type === 'gcp') {
      result = await scanGCPIntegration(integrationId, organizationId)
    } else if (integration.type === 'cloudflare') {
      result = await scanCloudflareIntegration(integrationId, organizationId)
    } else if (integration.type === 'aws') {
      result = await scanAWSIntegration(integrationId, organizationId)
    } else {
      throw new Error(`Unsupported integration type: ${integration.type}`)
    }

    const finishedAt = new Date()

    // scan_logs 更新と integrations.lastScannedAt 更新をアトミックに
    await db.transaction(async (tx) => {
      await tx
        .update(scanLogs)
        .set({
          status: 'success',
          locationsFound: result.found,
          locationsNew: result.created,
          locationsUpdated: result.updated,
          locationsDeleted: result.deleted,
          finishedAt,
        })
        .where(eq(scanLogs.id, logId))

      await tx
        .update(integrations)
        .set({ lastScannedAt: finishedAt, updatedAt: finishedAt })
        .where(eq(integrations.id, integrationId))
    })

    console.log(
      `[scanner] Scan complete — found: ${result.found}, new: ${result.created}, updated: ${result.updated}, deleted: ${result.deleted}`,
    )
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    console.error(`[scanner] Scan failed:`, err)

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

    throw err
  }
}

// CLI エントリーポイント: INTEGRATION_ID と ORGANIZATION_ID を環境変数から取得
if (process.env['INTEGRATION_ID'] && process.env['ORGANIZATION_ID']) {
  const integrationId = process.env['INTEGRATION_ID']
  const organizationId = process.env['ORGANIZATION_ID']

  runScan(integrationId, organizationId)
    .then(() => process.exit(0))
    .catch(() => process.exit(1))
}
