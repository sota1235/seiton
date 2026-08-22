import { PgBoss, fromDrizzle } from 'pg-boss'
import type { Job } from 'pg-boss'
import { buildPgConnectionConfig } from './connection-config'
import { sql } from 'drizzle-orm'
import type { DbTransaction } from '@seiton/db'
import {
  DAILY_SCAN_CRON,
  DAILY_SCAN_TIMEZONE,
  SCAN_JOB_BATCH_SIZE,
  SCAN_JOB_EXPIRE_SECONDS,
  SCAN_JOB_RETRY_LIMIT,
  SCAN_QUEUE,
  SCAN_SCHEDULE_QUEUE,
} from './types'
import type { EnqueueScanResult, ScanJobData, ScanQueue, ScanWorker } from './types'

export type PgBossScanQueueOptions = {
  /** 省略時は DATABASE_URL 環境変数を使用 */
  connectionString?: string
  /**
   * worker ロール: スケジューラ・メンテナンス処理を有効化する。
   * 投入専用（web）は producer のままにして常駐処理を持たせない。
   */
  role?: 'producer' | 'worker'
}

/**
 * pg-boss による ScanQueue / ScanWorker の実装。
 *
 * pg-boss への依存はこのファイルに閉じ込めること。呼び出し側は
 * types.ts のインターフェースのみを参照する。
 */
export class PgBossScanQueue implements ScanQueue, ScanWorker {
  private readonly boss: PgBoss
  private readonly role: 'producer' | 'worker'
  private started = false

  constructor(options?: PgBossScanQueueOptions) {
    const connectionString = options?.connectionString ?? process.env['DATABASE_URL']
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set')
    }
    this.role = options?.role ?? 'producer'

    // Cloud SQL の Unix ソケット接続対応（詳細は connection-config.ts を参照）
    const socketHost = process.env['INSTANCE_UNIX_SOCKET']
    this.boss = new PgBoss({
      ...buildPgConnectionConfig(connectionString, socketHost),
      // スケジューラ・メンテナンス（アーカイブ等）は worker のみが担う。
      // web は投入だけなので余計な常駐処理・接続を持たせない
      schedule: this.role === 'worker',
      supervise: this.role === 'worker',
      max: this.role === 'worker' ? 5 : 2,
    })
    // エラーを購読しないと EventEmitter がプロセスを落とすため必ず購読する
    this.boss.on('error', (err: Error) => {
      console.error('[queue] pg-boss error:', err)
    })
  }

  async start(): Promise<void> {
    if (this.started) return
    await this.boss.start()
    await this.ensureQueues()
    this.started = true
  }

  async stop(): Promise<void> {
    if (!this.started) return
    // graceful: 実行中ジョブの完了を待ってから停止する
    await this.boss.stop({ graceful: true, timeout: 30_000 })
    this.started = false
  }

  private async ensureQueues(): Promise<void> {
    // policy 'short': singletonKey ごとにキュー待ち（created 状態）を 1 件に制限する。
    // 「スキャン実行」の連打・スケジューラとの競合の最終防衛線
    //（一次防衛は request-scan.ts の scan_logs チェック）
    await this.ensureQueue(SCAN_QUEUE, {
      policy: 'short',
      retryLimit: SCAN_JOB_RETRY_LIMIT,
      retryDelay: 60,
      retryBackoff: true,
      expireInSeconds: SCAN_JOB_EXPIRE_SECONDS,
    })
    // 定期発火は多重実行させない
    await this.ensureQueue(SCAN_SCHEDULE_QUEUE, {
      policy: 'short',
      retryLimit: 1,
      expireInSeconds: 10 * 60,
    })
  }

  private async ensureQueue(
    name: string,
    options: Parameters<PgBoss['createQueue']>[1],
  ): Promise<void> {
    const existing = await this.boss.getQueue(name)
    if (existing) return
    try {
      await this.boss.createQueue(name, options)
    } catch (err) {
      // web と worker が同時に起動した場合の作成競合は無視してよい
      const recheck = await this.boss.getQueue(name)
      if (!recheck) throw err
    }
  }

  async enqueueScan(
    data: ScanJobData,
    options?: { tx?: DbTransaction },
  ): Promise<EnqueueScanResult> {
    if (!this.started) {
      throw new Error('PgBossScanQueue is not started')
    }
    const jobId = await this.boss.send(SCAN_QUEUE, data, {
      // キュー待ちの重複投入防止（policy 'short' と組で機能する）
      singletonKey: data.integrationId,
      ...(options?.tx ? { db: fromDrizzle(options.tx, sql) } : {}),
    })
    return { enqueued: jobId !== null }
  }

  async onScanJob(handler: (data: ScanJobData) => Promise<void>): Promise<void> {
    await this.boss.work<ScanJobData>(
      SCAN_QUEUE,
      { batchSize: SCAN_JOB_BATCH_SIZE },
      async (jobs: Job<ScanJobData>[]) => {
        // バッチで受けたジョブは並走させる（スキャンは I/O バウンド）。
        // 個々の失敗はジョブ単位で伝播させたいため allSettled で集約し、
        // 1 件でも失敗していればバッチ全体を失敗させる（成功分は冪等なので
        // リトライで再実行されても差分なしで完了する）
        const results = await Promise.allSettled(jobs.map((job: Job<ScanJobData>) => handler(job.data)))
        const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
        if (failed) throw failed.reason
      },
    )
  }

  async onScheduledScanTick(handler: () => Promise<void>): Promise<void> {
    await this.boss.work(SCAN_SCHEDULE_QUEUE, async () => {
      await handler()
    })
  }

  async registerDailyScanSchedule(): Promise<void> {
    // schedule は同名キューへの登録を upsert するため冪等
    await this.boss.schedule(SCAN_SCHEDULE_QUEUE, DAILY_SCAN_CRON, undefined, {
      tz: DAILY_SCAN_TIMEZONE,
    })
  }
}

let sharedQueue: Promise<PgBossScanQueue> | undefined

/**
 * 投入専用（producer）の共有インスタンスを返す。
 * Next.js の Route Handler から呼ばれるため、プロセス内で 1 つに保つ。
 */
export function getScanQueue(): Promise<PgBossScanQueue> {
  if (!sharedQueue) {
    sharedQueue = (async () => {
      const queue = new PgBossScanQueue({ role: 'producer' })
      await queue.start()
      return queue
    })()
    // 起動失敗時は次回呼び出しで再試行できるようにする
    sharedQueue.catch(() => {
      sharedQueue = undefined
    })
  }
  return sharedQueue
}
