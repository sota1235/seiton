import { PgBossScanQueue } from '@seiton/queue'
import { describeError } from '@seiton/shared/describe-error'
import { createWorkerServer } from './worker-server'

/**
 * scanner のエントリーポイント（呼び出し駆動ドレイン）。
 *
 * min=0 の Cloud Run Service では常駐ポーリング（pg-boss の work）が維持できない
 * ため、HTTP で叩かれたときだけ scan キューを空になるまで処理して返す。
 * 待機中はインスタンスが 0 に縮小し、待機コストが発生しない。
 *
 * - POST /drain         : scan キューを空になるまで処理する（Cloud Scheduler の
 *                         ハートビート・日次処理の後段から呼ばれる）。新しく見つかった漏洩の
 *                         Slack への通知も並行して行う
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

/** 停止するときに、応答していないリクエストを待つ時間。Cloud Run が強制終了する 10 秒より短くする */
const SHUTDOWN_WAIT_MS = 8_000

async function main(): Promise<void> {
  const queue = new PgBossScanQueue({ role: 'worker' })

  // Cloud Run の startup probe（/healthz）が pg-boss の初期化（DB接続・スキーマ作成）中に
  // connection-refused で失敗しないよう、HTTP サーバーはキュー接続より先に立てる。
  // 初期化完了前に /drain が来た場合は drainScanQueue が not-started で弾き（500）、
  // Cloud Scheduler が次のトリガーで再試行する
  const port = Number(process.env['PORT'] ?? 8080)
  const server = createWorkerServer(queue, DRAIN_MAX_SECONDS * 1000)
  server.listen(port, () => {
    console.log(`[worker] Scanner listening on :${port} (drain-on-request)`)
  })

  await queue.start()

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[worker] Received ${signal}, shutting down...`)
    const closed = new Promise((resolve) => server.close(resolve))
    // 実行中の drain の完了を待って停止する。Cloud Run の猶予内に終わらない
    // 場合はジョブが expire → 次のトリガーで再処理される
    await queue.stop()
    // 送信中の通知を待つ。途中で止まると、同じ通知が次の起動でもう一度届く
    await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, SHUTDOWN_WAIT_MS))])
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
