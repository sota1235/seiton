import { PgBoss, fromDrizzle } from 'pg-boss'
import type { Job } from 'pg-boss'
import { buildPgConnectionConfig } from './connection-config'
import { sql } from 'drizzle-orm'
import type { DbTransaction } from '@seiton/db'
import {
  SCAN_JOB_BATCH_SIZE,
  SCAN_JOB_EXPIRE_SECONDS,
  SCAN_JOB_RETRY_LIMIT,
  SCAN_QUEUE,
} from './types'
import type {
  DrainResult,
  EnqueueScanResult,
  ScanJobData,
  ScanQueue,
  ScanWorker,
} from './types'

export type PgBossScanQueueOptions = {
  /** 省略時は DATABASE_URL 環境変数を使用 */
  connectionString?: string
  /**
   * worker ロール: スケジューラ・メンテナンス処理を有効化する。
   * 投入専用（web）は producer のままにして常駐処理を持たせない。
   */
  role?: 'producer' | 'worker'
  /** キューのテーブルを置くスキーマ。省略時は pg-boss の既定。統合テストが、開発中のジョブと混ざらないように使う */
  schema?: string
}

/**
 * ジョブを並走させる。ただし同じインテグレーションのものは順番に処理する。
 * 重複の防止が効くのはキュー待ちだけなので、失敗したスキャンの再試行と、その間に手動で実行した
 * スキャンが同じバッチに入ることがある。並走すると、同じキーを台帳に二重登録しうる
 */
function runJobs(
  jobs: Job<ScanJobData>[],
  handler: (data: ScanJobData) => Promise<void>,
): Promise<PromiseSettledResult<void>[]> {
  const lastByIntegration = new Map<string, Promise<unknown>>()
  return Promise.allSettled(
    jobs.map(({ data }) => {
      const previous = lastByIntegration.get(data.integrationId) ?? Promise.resolve()
      const current = previous.catch(() => undefined).then(() => handler(data))
      lastByIntegration.set(data.integrationId, current)
      return current
    }),
  )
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
      // 定期スキャンは pg-boss の cron ではなく Cloud Scheduler で駆動するため
      // scheduler は常に無効。メンテナンス（アーカイブ・期限切れジョブの回収）は
      // worker のみが担う。web は投入だけなので余計な常駐処理・接続を持たせない
      schedule: false,
      ...(options?.schema ? { schema: options.schema } : {}),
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

  async drainScanQueue(
    handler: (data: ScanJobData) => Promise<void>,
    options?: { maxMillis?: number },
  ): Promise<DrainResult> {
    if (!this.started) {
      throw new Error('PgBossScanQueue is not started')
    }
    const deadline = options?.maxMillis !== undefined ? Date.now() + options.maxMillis : null
    let processed = 0
    let failed = 0

    for (;;) {
      if (deadline !== null && Date.now() >= deadline) {
        // 時間切れ。未処理はキューに残るため、次のトリガー（ハートビート）で継続される
        return { processed, failed, drained: false }
      }

      const jobs = await this.boss.fetch<ScanJobData>(SCAN_QUEUE, {
        batchSize: SCAN_JOB_BATCH_SIZE,
      })
      if (jobs.length === 0) {
        return { processed, failed, drained: true }
      }

      // バッチ内は接続ごとに並走させる（スキャンは I/O バウンド）。個々の成否は
      // ジョブ単位で complete / fail する（失敗は冪等なのでリトライで回復）
      const results = await runJobs(jobs, handler)
      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i]!
        const result = results[i]!
        if (result.status === 'fulfilled') {
          await this.boss.complete(SCAN_QUEUE, job.id)
          processed++
        } else {
          const reason = result.reason
          const message = reason instanceof Error ? reason.message : String(reason)
          await this.boss.fail(SCAN_QUEUE, job.id, { message })
          failed++
        }
      }
    }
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
