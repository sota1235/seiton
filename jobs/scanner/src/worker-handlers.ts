import { listScanTargets } from '@seiton/db'
import { requestScan } from '@seiton/queue'
import type { ScanJobData, ScanQueue } from '@seiton/queue'
import { runScan } from './index'

/**
 * scanner worker のジョブハンドラ。エントリーポイント（worker.ts）から
 * 分離してテスト可能にしている。
 */

/** scan キューのジョブ 1 件を処理する */
export async function handleScanJob(data: ScanJobData): Promise<void> {
  console.log(
    `[worker] Scan job started — integration: ${data.integrationId}, trigger: ${data.trigger}`,
  )
  try {
    await runScan(data.integrationId, data.organizationId, { scanLogId: data.scanLogId })
  } catch (err) {
    // runScan 内で scan_logs は failed 済み。ジョブ側のリトライに委ねるため再スロー
    console.error(`[worker] Scan job failed — integration: ${data.integrationId}`, err)
    throw err
  }
}

/** 定期スキャンの発火: 全テナント・全インテグレーションの scan ジョブを投入する */
export async function handleScheduledScanTick(queue: ScanQueue): Promise<void> {
  const targets = await listScanTargets()
  console.log(`[worker] Scheduled scan tick — ${targets.length} integration(s)`)
  for (const target of targets) {
    try {
      const result = await requestScan(queue, {
        integrationId: target.integrationId,
        organizationId: target.organizationId,
        trigger: 'scheduled',
      })
      if (result.status === 'already_active') {
        console.log(`[worker] Skip (already active) — integration: ${target.integrationId}`)
      }
    } catch (err) {
      // 1 件の投入失敗で他のインテグレーションの定期スキャンを止めない
      console.error(`[worker] Failed to enqueue — integration: ${target.integrationId}`, err)
    }
  }
}
