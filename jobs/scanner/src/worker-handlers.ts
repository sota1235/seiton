import { listScanTargets } from '@seiton/db'
import { requestScan } from '@seiton/queue'
import type { ScanJobContext, ScanJobData, ScanQueue } from '@seiton/queue'
import { runScan } from './index'

/**
 * scanner worker のジョブハンドラ。エントリーポイント（worker.ts）から
 * 分離してテスト可能にしている。
 */

/**
 * scan キューのジョブ 1 件を処理する。
 *
 * context.signal はジョブの時間上限で abort される。runScan へ渡し、上限を超えた
 * スキャンを失敗として記録させる（渡さないと scan_logs が running のまま残る）
 */
export async function handleScanJob(data: ScanJobData, context?: ScanJobContext): Promise<void> {
  console.log(
    `[worker] Scan job started — integration: ${data.integrationId}, trigger: ${data.trigger}`,
  )
  try {
    await runScan(data.integrationId, data.organizationId, {
      scanLogId: data.scanLogId,
      // exactOptionalPropertyTypes のため undefined を直接渡さず、ある場合だけ足す
      ...(context?.signal ? { signal: context.signal } : {}),
    })
  } catch (err) {
    // runScan 内で scan_logs は failed 済み。ジョブ側のリトライに委ねるため再スロー
    console.error(`[worker] Scan job failed — integration: ${data.integrationId}`, err)
    throw err
  }
}

/**
 * 日次スキャンの発火: 全テナント・全インテグレーションの scan ジョブを投入する。
 * Cloud Scheduler の日次トリガー（POST /enqueue/daily）から呼ばれる。
 */
export async function enqueueDailyScans(queue: ScanQueue): Promise<void> {
  const targets = await listScanTargets()
  console.log(`[worker] Daily scan enqueue — ${targets.length} integration(s)`)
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
