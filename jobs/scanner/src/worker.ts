import http from 'node:http'
import { PgBossScanQueue } from '@seiton/queue'
import { handleScanJob, handleScheduledScanTick } from './worker-handlers'

/**
 * scanner 常駐 worker のエントリーポイント。
 *
 * - scan キューを購読してスキャンを実行する
 * - 毎日 2:00 JST に全テナントのスキャンジョブを投入する（scan-schedule）
 * - Cloud Run Service として動かすため /healthz で 200 を返す HTTP リスナーを持つ
 *
 * 詳細: docs/spec-scan-async-execution.md
 */

function startHealthServer(): http.Server {
  // Cloud Run Service はポート待ち受けが必須のため、ヘルスチェック専用の
  // 最小限のリスナーを立てる（それ以外の HTTP インターフェースは持たない）
  const port = Number(process.env['PORT'] ?? 8080)
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/healthz' || req.url === '/')) {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
      return
    }
    res.writeHead(404).end()
  })
  server.listen(port, () => {
    console.log(`[worker] Health server listening on :${port}`)
  })
  return server
}

async function main(): Promise<void> {
  // Cloud Run の startup probe が初期化（DB 接続・pg-boss スキーマ作成）中に
  // 失敗しないよう、ヘルスサーバーはキュー接続より先に立てる。
  // キューの起動に失敗した場合は exit(1) でコンテナごと再起動させる
  const server = startHealthServer()

  const queue = new PgBossScanQueue({ role: 'worker' })
  await queue.start()
  await queue.registerDailyScanSchedule()
  await queue.onScanJob(handleScanJob)
  await queue.onScheduledScanTick(() => handleScheduledScanTick(queue))

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[worker] Received ${signal}, shutting down...`)
    server.close()
    // 実行中ジョブの完了を待って停止する。Cloud Run の猶予内に完了しない
    // 場合はジョブが expire → リトライで自己回復する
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
