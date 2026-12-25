import http from 'node:http'
import { PgBossScanQueue } from '@seiton/queue'
import { createDrainRunner, type DrainSummary } from './drain-runner'
import { resolveDrainMaxSeconds } from './worker-config'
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
 * - GET  /healthz       : Cloud Run のヘルスチェック
 *
 * 認証は Cloud Run の IAM invoker で担保するため、コンテナ側でのトークン検証は行わない
 * （ingress は Cloud Scheduler から到達できるよう ALL。docs/spec-scan-async-execution.md §5）。
 *
 * 詳細: docs/spec-scan-async-execution.md
 */

/**
 * ドレインの経過時間上限（秒）。Cloud Scheduler の attempt_deadline（heartbeat=320s）
 * より短くし、スケジューラが接続を切る前に drainScanQueue が drained=false で綺麗に
 * 返せるようにする（残ジョブは次の heartbeat で継続）。値は terraform 側の
 * SCANNER_DRAIN_MAX_SECONDS 環境変数で上書きできる。
 */
const DRAIN_MAX_SECONDS = resolveDrainMaxSeconds(process.env['SCANNER_DRAIN_MAX_SECONDS'])

/** 再起動の前に、処理中のリクエストが応答を返し終えるのを待つ上限 */
const RESTART_DRAIN_REQUESTS_TIMEOUT_MS = 10_000

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(payload)
}

function createServer(
  queue: PgBossScanQueue,
  drainUntilEmpty: () => Promise<DrainSummary>,
  /** ジョブを時間上限で打ち切ったドレインが終わったときに呼ばれる */
  onJobTimedOut: () => void,
): http.Server {
  const respondDrained = (res: http.ServerResponse, result: DrainSummary) => {
    if (result.timedOut > 0) {
      // 再起動に向けて、この応答を返したら接続を閉じる（keep-alive で残さない）
      res.setHeader('connection', 'close')
    }
    sendJson(res, 200, { status: 'ok', ...result })
    if (result.timedOut > 0) {
      // 応答の成否にかかわらず再起動する。時間上限に達する頃には、このリクエストは
      // 呼び出し元（Cloud Scheduler）のタイムアウトで既に切れていることが多く、応答の
      // 完了を待ち合わせると再起動されないままになる。書き出しは再起動の手前で待つ
      onJobTimedOut()
    }
  }

  return http.createServer((req, res) => {
    const url = req.url ?? '/'

    if (req.method === 'GET' && (url === '/healthz' || url === '/')) {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
      return
    }

    if (req.method === 'POST' && url === '/drain') {
      // リクエストを開いたまま drain する（min=0 でも実行中は CPU が保証される）
      drainUntilEmpty()
        .then((result) => respondDrained(res, result))
        .catch((err: unknown) => {
          console.error('[worker] /drain failed:', err)
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    if (req.method === 'POST' && url === '/enqueue/daily') {
      enqueueDailyScans(queue)
        .then(() => drainUntilEmpty())
        .then((result) => respondDrained(res, result))
        .catch((err: unknown) => {
          console.error('[worker] /enqueue/daily failed:', err)
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    res.writeHead(404).end()
  })
}

/** 処理中のリクエストが終わるのを待ってサーバーを閉じる（上限付き） */
function closeServer(server: http.Server, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs)
    server.close(() => {
      clearTimeout(timer)
      resolve()
    })
    // keep-alive で開いたままの空き接続があると close が完了しないため先に閉じる
    server.closeIdleConnections()
  })
}

async function main(): Promise<void> {
  const queue = new PgBossScanQueue({ role: 'worker' })
  const drainUntilEmpty = createDrainRunner(queue, handleScanJob, {
    maxMillis: DRAIN_MAX_SECONDS * 1000,
  })

  let shuttingDown = false

  /**
   * ジョブを時間上限で打ち切った後の再起動。
   *
   * 打ち切ったスキャンの処理（応答待ちの接続・その後の DB 書き込み）はプロセス内に残り、
   * 外から止める手段がない。放置するとリトライと二重に走り得るため、プロセスごと終了して
   * 確実に止める。Cloud Run は次のトリガー（heartbeat）で新しいインスタンスを起動し、
   * 失敗にしたジョブはキューのリトライで再実行される。
   */
  const restartAfterJobTimeout = async () => {
    if (shuttingDown) return
    shuttingDown = true
    console.error('[worker] A scan job exceeded its time limit; restarting to stop the leftover work')
    // 処理中のリクエスト（このドレインの応答、/enqueue/daily の投入など）は最後まで応答させる
    await closeServer(server, RESTART_DRAIN_REQUESTS_TIMEOUT_MS)
    try {
      await queue.stop()
    } catch (err) {
      console.error('[worker] Failed to stop the queue before restarting:', err)
    } finally {
      // キューを止められなくても必ず終了する（残った処理を止めることが目的のため）
      process.exit(1)
    }
  }

  // Cloud Run の startup probe（/healthz）が pg-boss の初期化（DB接続・スキーマ作成）中に
  // connection-refused で失敗しないよう、HTTP サーバーはキュー接続より先に立てる。
  // 初期化完了前に /drain が来た場合は drainScanQueue が not-started で弾き（500）、
  // Cloud Scheduler が次のトリガーで再試行する
  const port = Number(process.env['PORT'] ?? 8080)
  const server = createServer(queue, drainUntilEmpty, () => void restartAfterJobTimeout())
  server.listen(port, () => {
    console.log(`[worker] Scanner listening on :${port} (drain-on-request)`)
  })

  await queue.start()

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
  console.error('[worker] Fatal error on startup:', err)
  process.exit(1)
})
