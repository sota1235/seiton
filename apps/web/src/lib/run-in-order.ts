/** 1 件の結果。halt は、続けても失敗する見込みのため残りを止める */
export type RunResult = 'done' | 'failed' | 'halt'

export type RunSummary = { done: number; failed: number; halted: boolean }

/**
 * 一括処理で、1 件ずつ順に実行する。1 件の失敗では止めず、残りを続ける。
 * 外部サービスの回数制限にかからないよう、成功するたびに intervalMs だけ間を空ける
 */
export async function runInOrder<T>(
  items: readonly T[],
  run: (item: T) => Promise<RunResult>,
  options: {
    intervalMs: number
    isStopped: () => boolean
    /** 終わった件数（失敗を含む） */
    onProgress: (finished: number) => void
  },
): Promise<RunSummary> {
  const summary: RunSummary = { done: 0, failed: 0, halted: false }
  for (const [index, item] of items.entries()) {
    if (options.isStopped()) break
    const result = await run(item)
    if (result === 'done') summary.done += 1
    else summary.failed += 1
    options.onProgress(index + 1)
    if (result === 'halt') {
      summary.halted = true
      break
    }
    if (result === 'done' && index < items.length - 1 && !options.isStopped()) {
      await new Promise((resolve) => setTimeout(resolve, options.intervalMs))
    }
  }
  return summary
}
