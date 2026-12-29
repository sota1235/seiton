import http from 'node:http'
import type { DrainResult, ScanQueue, ScanWorker } from '@seiton/queue'
import { describeError } from '@seiton/shared/describe-error'
import { notifyDeadlines } from './deadline-notification'
import { syncIssues } from './issue-sync'
import { notifyLeaks, type LeakNotifyResult } from './leak-notification'
import { enqueueDailyScans, handleScanJob } from './worker-handlers'

type WorkerQueue = ScanQueue & Pick<ScanWorker, 'drainScanQueue'>

/**
 * 同一インスタンス内でのドレイン多重起動を防ぐ。max-instances=1 と併せて
 * 「同時に走るドレインは常に 1 本」を保証する。ドレイン中に届いたトリガーは
 * rerun フラグを立て、現在のドレイン完了後にもう一度だけ流し直す
 * （最後の fetch 後に投入されたジョブの取りこぼしを防ぐ）。
 *
 * maxMillis は流し直しも含めた全体の上限。流し直すたびに数え直すと、
 * Cloud Scheduler が接続を切る時間（attempt_deadline）を超えてしまう
 */
function createDrainer(queue: WorkerQueue, maxMillis: number) {
  let draining = false
  let rerun = false

  return async function drainUntilEmpty(): Promise<DrainResult & { reran: boolean }> {
    if (draining) {
      rerun = true
      return { processed: 0, failed: 0, drained: false, reran: false }
    }
    draining = true
    const deadline = Date.now() + maxMillis
    let processed = 0
    let failed = 0
    let drained = true
    let reran = false
    try {
      do {
        rerun = false
        const result = await queue.drainScanQueue(handleScanJob, {
          maxMillis: Math.max(0, deadline - Date.now()),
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
}

/**
 * 漏洩の通知。二重に送らないよう、前の呼び出しの分が終わっていなければ何もしない。
 * スキャンの処理には影響させないため、失敗はログに残すだけにする
 */
function createLeakNotifier() {
  let running = false

  return async function notify(): Promise<LeakNotifyResult | null> {
    if (running) return null
    running = true
    try {
      return await notifyLeaks()
    } catch (err) {
      console.error('[worker] Failed to notify leaks:', describeError(err))
      return null
    } finally {
      running = false
    }
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(payload)
}

/** scanner の HTTP サーバーを作る。呼び出し元と各パスの役割は worker.ts を参照 */
export function createWorkerServer(queue: WorkerQueue, drainMaxMillis: number): http.Server {
  const drainUntilEmpty = createDrainer(queue, drainMaxMillis)
  const notifyNewLeaks = createLeakNotifier()

  return http.createServer((req, res) => {
    const url = req.url ?? '/'

    if (req.method === 'GET' && (url === '/healthz' || url === '/')) {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
      return
    }

    if (req.method === 'POST' && url === '/drain') {
      // リクエストを開いたまま drain する（min=0 でも実行中は CPU が保証される）
      // スキャンが長引いても漏洩の通知を待たせないよう、並行して行う
      const leakNotifier = notifyNewLeaks()
      drainUntilEmpty()
        // 応答を返すと Cloud Run の CPU が絞られるため、スキャンが失敗しても通知の終わりを待つ
        .finally(() => leakNotifier)
        .then(async (result) => ({ result, leakNotifications: await leakNotifier }))
        .then(({ result, leakNotifications }) => sendJson(res, 200, { status: 'ok', ...result, leakNotifications }))
        .catch((err: unknown) => {
          console.error('[worker] /drain failed:', describeError(err))
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    if (req.method === 'POST' && url === '/enqueue/daily') {
      enqueueDailyScans(queue)
        .then(() => drainUntilEmpty())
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
