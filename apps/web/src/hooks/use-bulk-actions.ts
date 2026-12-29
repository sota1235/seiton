import { useEffect, useRef, useState } from 'react'
import { applicableTargets, type BulkAction } from '@/lib/bulk-action'
import { runInOrder, type RunResult } from '@/lib/run-in-order'

type RowError = { rowKey: string; targetKey: string; message: string }

/** 一覧からの操作を実行し、進み具合と失敗を持つ。1 件ずつの操作と、選んだものをまとめて処理する操作で共用する */
export function useBulkActions<T extends { key: string }>(options: {
  /** まとめて処理して成功した対象。選択から外すのに使う */
  onBulkDone: (target: T) => void
}) {
  const [busy, setBusy] = useState<string[]>([])
  const [errors, setErrors] = useState<RowError[]>([])
  const [progress, setProgress] = useState<{ label: string; finished: number; total: number } | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [isStopping, setIsStopping] = useState(false)
  const stoppedRef = useRef(false)

  // 画面を離れたら、見えないところで続けない
  useEffect(() => {
    stoppedRef.current = false
    return () => {
      stoppedRef.current = true
    }
  }, [])

  async function execute(action: BulkAction<T>, target: T, rowKey: string): Promise<RunResult> {
    const busyKey = `${action.id}:${target.key}`
    setBusy((keys) => [...keys, busyKey])
    // 同じ対象の別の行に残っている失敗も、やり直したら古い
    setErrors((prev) => prev.filter((error) => error.targetKey !== target.key))
    const result = await action.run(target)
    if (result.status !== 'done') {
      setErrors((prev) => [...prev, { rowKey, targetKey: target.key, message: result.message }])
    }
    setBusy((keys) => keys.filter((key) => key !== busyKey))
    return result.status
  }

  async function runAll(action: BulkAction<T>, selected: readonly T[]) {
    const targets = applicableTargets(action, selected)
    const showProgress = (finished: number) =>
      setProgress({ label: action.runningLabel, finished, total: targets.length })
    stoppedRef.current = false
    setIsStopping(false)
    setSummaryError(null)
    showProgress(0)
    const { failed, halted } = await runInOrder(
      targets,
      async (target) => {
        const result = await execute(action, target, action.rowKeyOf(target) ?? target.key)
        if (result === 'done') options.onBulkDone(target)
        return result
      },
      { intervalMs: action.intervalMs, isStopped: () => stoppedRef.current, onProgress: showProgress },
    )
    setProgress(null)
    if (failed > 0) {
      const reason = `${action.failedMessage(failed)}。理由は一覧の行に表示しています`
      setSummaryError(halted ? `${reason}。続けても失敗する見込みのため、途中で止めました。残りは選択したままです` : reason)
    }
  }

  return {
    isBusy: (action: BulkAction<T>, target: T) => busy.includes(`${action.id}:${target.key}`),
    /** その行の操作が失敗した理由 */
    errorOf: (rowKey: string) => errors.find((error) => error.rowKey === rowKey)?.message ?? null,
    /** まとめて処理している間だけ入る */
    progress,
    summaryError,
    isStopping,
    /** 行のボタンからの 1 件だけの操作 */
    runOne: (action: BulkAction<T>, target: T, rowKey: string) => {
      setSummaryError(null)
      return execute(action, target, rowKey)
    },
    runAll,
    stop: () => {
      stoppedRef.current = true
      setIsStopping(true)
    },
    clearSummaryError: () => setSummaryError(null),
  }
}
