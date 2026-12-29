/**
 * ジョブ 1 件の処理に時間上限を付ける（pg-boss に依存しない純粋なロジック）。
 *
 * Promise はキャンセルできないため、上限を超えても元の処理を止める手段は
 * AbortSignal による協調的な中断しかない。ここでは
 *   1. 上限に達したら signal を abort してハンドラに中断を伝え、
 *   2. ハンドラが後始末（失敗の記録など）を終えるのを少しだけ待ち、
 *   3. それでも終わらなければ待つのをやめて timed_out を返す
 * ところまでを担う。応答しないハンドラの残りをどう片付けるか（scanner は
 * プロセスを再起動する）は呼び出し側の責務とする（docs/adr/040-scan-job-time-limit.md）。
 */

/** ジョブが時間上限を超えたことを表すエラー。ハンドラへは AbortSignal の reason として渡る */
export class ScanJobTimeoutError extends Error {
  constructor(public readonly timeoutMillis: number) {
    // スキャン履歴のエラー内容としてそのまま表示されるため、利用者が読める文言にする
    super(`制限時間（${formatDuration(timeoutMillis)}）を超えたため打ち切りました`)
    this.name = 'ScanJobTimeoutError'
  }
}

function formatDuration(millis: number): string {
  const seconds = Math.round(millis / 1000)
  return seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} 分` : `${seconds} 秒`
}

export type JobOutcome =
  | { status: 'fulfilled' }
  | { status: 'rejected'; reason: unknown }
  | { status: 'timed_out'; reason: ScanJobTimeoutError }

/** abort を伝えてから、ハンドラの後始末（失敗の記録など）を待つ時間 */
export const JOB_ABORT_GRACE_MILLIS = 10_000

export async function runJobWithTimeout(
  run: (signal: AbortSignal) => Promise<void>,
  options: { timeoutMillis: number; abortGraceMillis?: number },
): Promise<JobOutcome> {
  const controller = new AbortController()

  // async 関数で包み、ハンドラが同期的に throw した場合も reject として扱う。
  // then で両方の結果を受けるため、打ち切った後に reject されても unhandled rejection にならない
  const settled: Promise<JobOutcome> = (async () => run(controller.signal))().then(
    () => ({ status: 'fulfilled' }),
    (reason: unknown) => ({ status: 'rejected', reason }),
  )

  const timeout = createTimer(options.timeoutMillis)
  const first = await Promise.race([settled, timeout.promise])
  timeout.clear()
  if (first !== TIMER_FIRED) return first

  const reason = new ScanJobTimeoutError(options.timeoutMillis)
  controller.abort(reason)

  const grace = createTimer(options.abortGraceMillis ?? JOB_ABORT_GRACE_MILLIS)
  await Promise.race([settled, grace.promise])
  grace.clear()

  return { status: 'timed_out', reason }
}

const TIMER_FIRED = Symbol('timer-fired')

/** 後から止められるタイマー。止め忘れるとプロセスの終了を妨げるため必ず clear すること */
function createTimer(millis: number): { promise: Promise<typeof TIMER_FIRED>; clear: () => void } {
  let handle: ReturnType<typeof setTimeout> | undefined
  const promise = new Promise<typeof TIMER_FIRED>((resolve) => {
    handle = setTimeout(() => resolve(TIMER_FIRED), millis)
  })
  return { promise, clear: () => clearTimeout(handle) }
}
