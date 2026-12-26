import type {
  DrainResult,
  EnqueueScanResult,
  ScanJobData,
  ScanQueue,
  ScanWorker,
} from './types'

/**
 * テスト用のインメモリ実装。
 *
 * pg-boss なしで ScanQueue / ScanWorker の契約を満たす。アプリ側の
 * 単体テストと、インターフェースだけに依存できていることの常時検証に使う
 * （docs/specs/spec-scan-async-execution.md §2.3 の規律 5）。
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

  async drainScanQueue(
    handler: (data: ScanJobData) => Promise<void>,
    _options?: { maxMillis?: number },
  ): Promise<DrainResult> {
    if (!this.started) {
      throw new Error('InMemoryScanQueue is not started')
    }
    let processed = 0
    let failed = 0
    while (this.pendingJobs.length > 0) {
      const job = this.pendingJobs.shift()
      if (!job) break
      try {
        await handler(job)
        processed++
      } catch {
        // 実実装では fail → リトライ。テスト用途では失敗件数の集計のみ行う
        failed++
      }
    }
    return { processed, failed, drained: true }
  }
}
