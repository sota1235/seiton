import { createId } from '@paralleldrive/cuid2'
import { createQueuedScanLogInTx, db, findActiveScanLog } from '@seiton/db'
import { SCAN_ACTIVE_WINDOW_MINUTES } from './types'
import type { ScanQueue, ScanTrigger } from './types'

export type RequestScanInput = {
  integrationId: string
  organizationId: string
  trigger: ScanTrigger
  /** 手動実行したユーザー ID。scheduled 実行は指定しない */
  triggeredBy?: string | null
}

export type RequestScanResult =
  | { status: 'queued'; scanLogId: string }
  | { status: 'already_active'; scanLogId?: string }

/** enqueue の重複検知でトランザクションをロールバックさせるための内部エラー */
class DuplicateEnqueueError extends Error {
  constructor() {
    super('scan job is already enqueued')
    this.name = 'DuplicateEnqueueError'
  }
}

/**
 * スキャンの実行を要求する（Web の手動実行・定期実行の共通経路）。
 *
 * 1. scan_logs に進行中（queued / running）のログがあれば投入しない
 * 2. scan_logs への `queued` ログ作成とジョブ投入を同一トランザクションで実行
 * 3. キュー側の重複検知（singletonKey）に掛かった場合はロールバックして
 *    ログを残さない
 */
export async function requestScan(
  queue: ScanQueue,
  input: RequestScanInput,
): Promise<RequestScanResult> {
  const active = await findActiveScanLog(
    input.integrationId,
    input.organizationId,
    SCAN_ACTIVE_WINDOW_MINUTES,
  )
  if (active) {
    return { status: 'already_active', scanLogId: active.id }
  }

  const scanLogId = createId()
  try {
    await db.transaction(async (tx) => {
      await createQueuedScanLogInTx(tx, {
        id: scanLogId,
        integrationId: input.integrationId,
        organizationId: input.organizationId,
        trigger: input.trigger,
        triggeredBy: input.triggeredBy ?? null,
      })
      const result = await queue.enqueueScan(
        {
          scanLogId,
          integrationId: input.integrationId,
          organizationId: input.organizationId,
          trigger: input.trigger,
        },
        { tx },
      )
      if (!result.enqueued) {
        throw new DuplicateEnqueueError()
      }
    })
  } catch (err) {
    if (err instanceof DuplicateEnqueueError) {
      // 同時リクエストに先を越されたケース。相手のログ ID が取れれば返す
      const concurrent = await findActiveScanLog(
        input.integrationId,
        input.organizationId,
        SCAN_ACTIVE_WINDOW_MINUTES,
      )
      return { status: 'already_active', ...(concurrent ? { scanLogId: concurrent.id } : {}) }
    }
    throw err
  }
  return { status: 'queued', scanLogId }
}
