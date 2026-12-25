import { runJobWithTimeout } from './run-job-with-timeout'
import { SCAN_JOB_TIMEOUT_SECONDS } from './types'
import type {
  DrainOptions,
  DrainResult,
  EnqueueScanResult,
  ScanJobData,
  ScanJobHandler,
  ScanQueue,
  ScanWorker,
} from './types'

/**
 * テスト用のインメモリ実装。
 *
 * pg-boss なしで ScanQueue / ScanWorker の契約を満たす。アプリ側の
 * 単体テストと、インターフェースだけに依存できていることの常時検証に使う
 * （docs/spec-scan-async-execution.md §2.3 の規律 5）。
 */
export class InMemoryScanQueue implements ScanQueue, ScanWorker {
  /** キュー待ちのジョブ（テストから参照可能） */
  readonly pendingJobs: ScanJobData[] = []
  /** これまでに投入された全ジョブ（テストの検証用） */
  readonly enqueuedJobs: ScanJobData[] = []

  private started = false

  async start(): Promise<void> {
    this.started = true
  }

  async stop(): Promise<void> {
    this.started = false
  }

  async enqueueScan(data: ScanJobData): Promise<EnqueueScanResult> {
    if (!this.started) {
      throw new Error('InMemoryScanQueue is not started')
    }
    // pg-boss の policy 'short' + singletonKey 相当: 同一インテグレーションの
    // キュー待ちが既にあれば投入しない
    const duplicated = this.pendingJobs.some((job) => job.integrationId === data.integrationId)
    if (duplicated) {
      return { enqueued: false }
    }
    this.pendingJobs.push(data)
    this.enqueuedJobs.push(data)
    return { enqueued: true }
  }

  async drainScanQueue(handler: ScanJobHandler, options?: DrainOptions): Promise<DrainResult> {
    if (!this.started) {
      throw new Error('InMemoryScanQueue is not started')
    }
    const jobTimeoutMillis = options?.jobTimeoutMillis ?? SCAN_JOB_TIMEOUT_SECONDS * 1000
    let processed = 0
    let failed = 0
    let timedOut = 0
    while (this.pendingJobs.length > 0) {
      const job = this.pendingJobs.shift()
      if (!job) break
      const outcome = await runJobWithTimeout((signal) => handler(job, { signal }), {
        timeoutMillis: jobTimeoutMillis,
      })
      if (outcome.status === 'fulfilled') {
        processed++
        continue
      }
      // 実実装では fail → リトライ。テスト用途では失敗件数の集計のみ行う
      failed++
      if (outcome.status === 'timed_out') {
        // 実実装と同じく、時間上限で打ち切ったら続きは処理しない
        timedOut++
        return { processed, failed, timedOut, drained: false }
      }
    }
    return { processed, failed, timedOut, drained: true }
  }
}
