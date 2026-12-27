import http from 'node:http'
import { PgBossScanQueue } from '@seiton/queue'
import { describeError } from '@seiton/shared/describe-error'
import type { DrainResult } from '@seiton/queue'
import { notifyDeadlines } from './deadline-notification'
import { syncIssues } from './issue-sync'
import { enqueueDailyScans, handleScanJob } from './worker-handlers'

/**
 * scanner のエントリーポイント（呼び出し駆動ドレイン）。
 *
 * min=0 の Cloud Run Service では常駐ポーリング（pg-boss の work）が維持できない
 * ため、HTTP で叩かれたときだけ scan キューを空になるまで処理して返す。
 * 待機中はインスタンスが 0 に縮小し、待機コストが発生しない。
 *
 * - POST /drain         : scan キューを空になるまで処理する（Cloud Scheduler の
 *                         ハートビート・日次処理の後段から呼ばれる）
 * - POST /enqueue/daily : 全テナントの scan ジョブを投入してから drain する
 *                         （Cloud Scheduler の日次トリガー 2:00 JST）
 * - POST /notify/daily  : 期限が近い・過ぎた Credential を Slack に通知する
 *                         （Cloud Scheduler の日次トリガー 9:00 JST）
 * - POST /sync/issues  : 外部の Issue と状態を同期する（Cloud Scheduler が 5 分毎に呼ぶ）
 * - GET  /healthz       : Cloud Run のヘルスチェック
 *
 * 認証は Cloud Run の内部 ingress + IAM invoker で担保するため、
 * コンテナ側でのトークン検証は行わない。
 *
 * 詳細: docs/specs/spec-scan-async-execution.md
 */

/**
 * ドレインの経過時間上限（秒）。Cloud Scheduler の attempt_deadline（heartbeat=320s）
 * より短くし、スケジューラが接続を切る前に drainScanQueue が drained=false で綺麗に
 * 返せるようにする（残ジョブは次の heartbeat で継続）。値は terraform 側の
 * SCANNER_DRAIN_MAX_SECONDS 環境変数で上書きできる。
 */
const DRAIN_MAX_SECONDS = Number(process.env['SCANNER_DRAIN_MAX_SECONDS'] ?? 300)

// 同一インスタンス内でのドレイン多重起動を防ぐ。max-instances=1 と併せて
// 「同時に走るドレインは常に 1 本」を保証する。ドレイン中に届いたトリガーは
// rerun フラグを立て、現在のドレイン完了後にもう一度だけ流し直す
//（最後の fetch 後に投入されたジョブの取りこぼしを防ぐ）
let draining = false
let rerun = false

async function drainUntilEmpty(queue: PgBossScanQueue): Promise<DrainResult & { reran: boolean }> {
  if (draining) {
    rerun = true
    return { processed: 0, failed: 0, drained: false, reran: false }
  }
  draining = true
  let processed = 0
  let failed = 0
  let drained = true
  let reran = false
  try {
    do {
      rerun = false
      const result = await queue.drainScanQueue(handleScanJob, {
        maxMillis: DRAIN_MAX_SECONDS * 1000,
      })
      processed += result.processed
      failed += result.failed
      drained = result.drained
      if (rerun) reran = true
    } while (rerun && drained)
  } finally {
    draining = false
  }
  return { processed, failed, drained, reran }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(payload)
}

function createServer(queue: PgBossScanQueue): http.Server {
  return http.createServer((req, res) => {
    const url = req.url ?? '/'

    if (req.method === 'GET' && (url === '/healthz' || url === '/')) {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
      return
    }

    if (req.method === 'POST' && url === '/drain') {
      // リクエストを開いたまま drain する（min=0 でも実行中は CPU が保証される）
      drainUntilEmpty(queue)
        .then((result) => sendJson(res, 200, { status: 'ok', ...result }))
        .catch((err: unknown) => {
          console.error('[worker] /drain failed:', describeError(err))
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    if (req.method === 'POST' && url === '/enqueue/daily') {
      enqueueDailyScans(queue)
        .then(() => drainUntilEmpty(queue))
        .then((result) => sendJson(res, 200, { status: 'ok', ...result }))
        .catch((err: unknown) => {
          console.error('[worker] /enqueue/daily failed:', describeError(err))
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    if (req.method === 'POST' && url === '/notify/daily') {
      // 一部の組織だけ失敗したときに再試行すると二重に届くため、失敗しても 200 を返し、件数とログで知らせる
      notifyDeadlines()
        .then((result) => sendJson(res, 200, { status: 'ok', ...result }))
        .catch((err: unknown) => {
          console.error('[worker] /notify/daily failed:', describeError(err))
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    if (req.method === 'POST' && url === '/sync/issues') {
      // 一部の接続だけ失敗しても 200 を返す。次の呼び出しで続きから同期するため、再試行は要らない
      syncIssues()
        .then((result) => sendJson(res, 200, { status: 'ok', ...result }))
        .catch((err: unknown) => {
          console.error('[worker] /sync/issues failed:', describeError(err))
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    res.writeHead(404).end()
  })
}

async function main(): Promise<void> {
  const queue = new PgBossScanQueue({ role: 'worker' })

  // Cloud Run の startup probe（/healthz）が pg-boss の初期化（DB接続・スキーマ作成）中に
  // connection-refused で失敗しないよう、HTTP サーバーはキュー接続より先に立てる。
  // 初期化完了前に /drain が来た場合は drainScanQueue が not-started で弾き（500）、
  // Cloud Scheduler が次のトリガーで再試行する
  const port = Number(process.env['PORT'] ?? 8080)
  const server = createServer(queue)
  server.listen(port, () => {
    console.log(`[worker] Scanner listening on :${port} (drain-on-request)`)
  })

  await queue.start()

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[worker] Received ${signal}, shutting down...`)
    server.close()
    // 実行中の drain の完了を待って停止する。Cloud Run の猶予内に終わらない
    // 場合はジョブが expire → 次のトリガーで再処理される
    await queue.stop()
    process.exit(0)
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))

  console.log('[worker] Scanner worker started')
}

main().catch((err) => {
  console.error('[worker] Fatal error on startup:', describeError(err))
  process.exit(1)
})
