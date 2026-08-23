import type { EnqueueScanResult, ScanJobData, ScanQueue, ScanWorker } from './types'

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
  registeredDailySchedule = false

  private scanHandler: ((data: ScanJobData) => Promise<void>) | undefined
  private scheduleHandler: (() => Promise<void>) | undefined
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

  async onScanJob(handler: (data: ScanJobData) => Promise<void>): Promise<void> {
    this.scanHandler = handler
  }

  async onScheduledScanTick(handler: () => Promise<void>): Promise<void> {
    this.scheduleHandler = handler
  }

  async registerDailyScanSchedule(): Promise<void> {
    this.registeredDailySchedule = true
  }

  /** キュー待ちのジョブをすべて処理する（テストから明示的に呼ぶ） */
  async processAll(): Promise<void> {
    if (!this.scanHandler) {
      throw new Error('onScanJob handler is not registered')
    }
    while (this.pendingJobs.length > 0) {
      const job = this.pendingJobs.shift()
      if (job) await this.scanHandler(job)
    }
  }

  /** 定期スキャンの発火をシミュレートする（テストから明示的に呼ぶ） */
  async fireScheduledScanTick(): Promise<void> {
    if (!this.scheduleHandler) {
      throw new Error('onScheduledScanTick handler is not registered')
    }
    await this.scheduleHandler()
  }
}
