import http from 'node:http'
import type { DrainResult, ScanQueue, ScanWorker } from '@seiton/queue'
import { describeError } from '@seiton/shared/describe-error'
import { notifyDeadlines } from './deadline-notification'
import { syncIssues } from './issue-sync'
import { enqueueDailyScans, handleScanJob } from './worker-handlers'

type WorkerQueue = ScanQueue & Pick<ScanWorker, 'drainScanQueue'>

type DrainSummary = DrainResult & {
  /** ドレイン中に別のトリガーが届いたか（届いた場合、空になった後にもう一度流し直す） */
  reran: boolean
}

const NOT_STARTED: DrainSummary = { processed: 0, failed: 0, timedOut: 0, drained: false, reran: false }

/**
 * 同一インスタンス内でのドレイン多重起動を防ぐ。max-instances=1 と併せて
 * 「同時に走るドレインは常に 1 本」を保証する。ドレイン中に届いたトリガーは
 * rerun フラグを立て、現在のドレイン完了後にもう一度だけ流し直す
 * （最後の fetch 後に投入されたジョブの取りこぼしを防ぐ）。
 *
 * maxMillis は流し直しも含めた全体の上限。流し直すたびに数え直すと、
 * Cloud Scheduler が接続を切る時間（attempt_deadline）を超えてしまう。
 *
 * ジョブを時間上限で打ち切った後は、新しいドレインを始めない。打ち切ったスキャンの処理が
 * プロセス内に残っていることがあり（Promise は止められない）、同じインテグレーションの
 * 再試行を同じプロセスで始めると二重に走りうるため。呼び出し側（worker.ts）は
 * timedOut を見てプロセスを再起動する（docs/adr/040-scan-job-time-limit.md）
 */
function createDrainer(queue: WorkerQueue, maxMillis: number) {
  let draining = false
  let rerun = false
  let restartRequired = false

  return async function drainUntilEmpty(): Promise<DrainSummary> {
    if (restartRequired) return NOT_STARTED
    if (draining) {
      rerun = true
      return NOT_STARTED
    }
    draining = true
    const deadline = Date.now() + maxMillis
    let processed = 0
    let failed = 0
    let timedOut = 0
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
        timedOut += result.timedOut
        drained = result.drained
        if (result.timedOut > 0) restartRequired = true
        if (rerun) reran = true
      } while (rerun && drained)
    } finally {
      draining = false
    }
    return { processed, failed, timedOut, drained, reran }
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(payload)
}

/**
 * scanner の HTTP サーバーを作る。呼び出し元と各パスの役割は worker.ts を参照。
 *
 * @param onJobTimedOut ジョブを時間上限で打ち切ったドレインの応答を返した後に呼ばれる
 */
export function createWorkerServer(
  queue: WorkerQueue,
  drainMaxMillis: number,
  onJobTimedOut: () => void,
): http.Server {
  const drainUntilEmpty = createDrainer(queue, drainMaxMillis)

  const respondDrained = (res: http.ServerResponse, result: DrainSummary) => {
    if (result.timedOut === 0) return sendJson(res, 200, { status: 'ok', ...result })
    // 再起動に向けて、この応答を返したら接続を閉じる（keep-alive で残さない）
    res.setHeader('connection', 'close')
    sendJson(res, 200, { status: 'ok', ...result })
    // 呼び出し元が既に接続を切っていても再起動する（時間上限に達する頃には、
    // 呼び出し元のタイムアウトで切れていることが多い）
    onJobTimedOut()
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
          console.error('[worker] /drain failed:', describeError(err))
          sendJson(res, 500, { status: 'error' })
        })
      return
    }

    if (req.method === 'POST' && url === '/enqueue/daily') {
      enqueueDailyScans(queue)
        .then(() => drainUntilEmpty())
        .then((result) => respondDrained(res, result))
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

/**
 * ジョブを時間上限で打ち切った後、プロセスを終了する前の後始末をする。
 *
 * 新しい呼び出しを受け付けるのをやめ、処理中の呼び出し（期限の通知・Issue の同期）が終わるのを
 * 待ってから、キューを止める。待たずに終了すると、呼び出し元は呼び直さないため、その日の通知が
 * 一部の組織に届かない。応答しない呼び出しで終了できなくなることがないよう、waitMillis で待つのを
 * やめる。キューを止められなくても、呼び出し側が必ず終了できるよう reject しない
 */
export async function stopBeforeRestart(
  server: http.Server,
  queue: Pick<ScanWorker, 'stop'>,
  waitMillis: number,
): Promise<void> {
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      clearInterval(sweep)
      resolve()
    }
    const timer = setTimeout(done, waitMillis)
    server.close(done)
    // keep-alive の接続は、応答を返した後も開いたまま残り、close が完了しない。
    // 今空いているものを閉じ、処理中だったものも空いたらすぐ閉じる
    server.closeIdleConnections()
    const sweep = setInterval(() => server.closeIdleConnections(), 100)
  })
  try {
    await queue.stop()
  } catch (err) {
    console.error('[worker] Failed to stop the queue before restarting:', describeError(err))
  }
}
