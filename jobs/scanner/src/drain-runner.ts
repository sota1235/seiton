import type { DrainResult, ScanJobHandler, ScanWorker } from '@seiton/queue'

export type DrainSummary = DrainResult & {
  /** ドレイン中に別のトリガーが届いたか（届いた場合、空になった後にもう一度流し直す） */
  reran: boolean
}

function skipped(): DrainSummary {
  return { processed: 0, failed: 0, timedOut: 0, drained: false, reran: false }
}

/**
 * 同一プロセス内でのドレイン多重起動を防ぐランナーを作る。
 *
 * max-instances=1 と併せて「同時に走るドレインは常に 1 本」を保証する。ドレイン中に
 * 届いたトリガーは rerun フラグを立て、現在のドレイン完了後にもう一度だけ流し直す
 * （最後の fetch 後に投入されたジョブの取りこぼしを防ぐ）。
 *
 * ジョブを時間上限で打ち切った後は、新しいドレインを始めない。打ち切ったスキャンの処理が
 * プロセス内に残っている可能性があり（Promise は止められない）、同じインテグレーションの
 * リトライを同じプロセスで始めると二重に走ってしまうため。呼び出し側（worker.ts）は
 * timedOut を見てプロセスを再起動する。
 */
export function createDrainRunner(
  queue: Pick<ScanWorker, 'drainScanQueue'>,
  handler: ScanJobHandler,
  options: { maxMillis: number },
): () => Promise<DrainSummary> {
  let draining = false
  let rerun = false
  let restartRequired = false

  return async function drainUntilEmpty(): Promise<DrainSummary> {
    if (restartRequired) {
      return skipped()
    }
    if (draining) {
      rerun = true
      return skipped()
    }
    draining = true
    let processed = 0
    let failed = 0
    let timedOut = 0
    let drained = true
    let reran = false
    try {
      do {
        rerun = false
        const result = await queue.drainScanQueue(handler, { maxMillis: options.maxMillis })
        processed += result.processed
        failed += result.failed
        timedOut += result.timedOut
        drained = result.drained
        if (result.timedOut > 0) restartRequired = true
        if (rerun) reran = true
      } while (rerun && drained && !restartRequired)
    } finally {
      draining = false
    }
    return { processed, failed, timedOut, drained, reran }
  }
}
