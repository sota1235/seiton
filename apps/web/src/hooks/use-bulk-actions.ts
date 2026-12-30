import { useEffect, useRef, useState } from 'react'
import { applicableTargets, type BulkAction } from '@/lib/bulk-action'
import { runInOrder, type RunResult } from '@/lib/run-in-order'

type RowError = { actionId: string; rowKey: string; targetKey: string; message: string }

/** isAbandoned は、一覧が切り替わって結果を出す場所がなくなったもの */
type Run = { isStopped: boolean; isAbandoned: boolean }

/**
 * 一覧からの操作を実行し、進み具合と失敗を持つ。1 件ずつの操作と、選んだものをまとめて処理する操作で共用する。
 * scope は一覧の表示条件。変わったら、見えないところで続けないように止め、前の一覧の結果を消す
 */
export function useBulkActions<T extends { key: string }>(options: {
  scope: string
  /** まとめて処理して成功した対象。選択から外すのに使う */
  onBulkDone: (target: T) => void
}) {
  const { scope } = options
  const [busy, setBusy] = useState<string[]>([])
  const [errors, setErrors] = useState<RowError[]>([])
  const [progress, setProgress] = useState<{ label: string; finished: number; total: number } | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [isStopping, setIsStopping] = useState(false)
  const runRef = useRef<Run | null>(null)

  const [currentScope, setCurrentScope] = useState(scope)
  if (scope !== currentScope) {
    setCurrentScope(scope)
    setErrors([])
    setProgress(null)
    setSummaryError(null)
  }

  // 一覧を切り替えたときと、画面を離れたときに止める
  useEffect(
    () => () => {
      if (runRef.current) Object.assign(runRef.current, { isStopped: true, isAbandoned: true })
      runRef.current = null
    },
    [scope],
  )

  async function execute(action: BulkAction<T>, target: T, rowKey: string): Promise<RunResult> {
    const busyKey = `${action.id}:${target.key}`
    setBusy((keys) => [...keys, busyKey])
    // 同じ対象の別の行に残っている失敗も、やり直したら古い
    setErrors((prev) => prev.filter((error) => error.targetKey !== target.key))
    const result = await action.run(target)
    if (result.status !== 'done') {
      setErrors((prev) => [...prev, { actionId: action.id, rowKey, targetKey: target.key, message: result.message }])
    }
    setBusy((keys) => keys.filter((key) => key !== busyKey))
    return result.status
  }

  async function runAll(action: BulkAction<T>, selected: readonly T[]) {
    const targets = applicableTargets(action, selected)
    const run: Run = { isStopped: false, isAbandoned: false }
    runRef.current = run
    const showProgress = (finished: number) => {
      if (!run.isAbandoned) setProgress({ label: action.runningLabel, finished, total: targets.length })
    }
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
      { intervalMs: action.intervalMs, isStopped: () => run.isStopped, onProgress: showProgress },
    )
    if (run.isAbandoned) return
    setProgress(null)
    if (failed > 0) {
      const reason = `${action.failedMessage(failed)}。理由は一覧の行に表示しています`
      setSummaryError(halted ? `${reason}。続けても失敗する見込みのため、途中で止めました。残りは選択したままです` : reason)
    }
  }

  return {
    /** どれかを処理している間。同じ対象を二重に処理しないよう、別の操作を始めさせない */
    hasBusy: busy.length > 0,
    isBusy: (action: BulkAction<T>, target: T) => busy.includes(`${action.id}:${target.key}`),
    /** その行の操作が失敗した理由。ほかの経路で済んで、操作の対象でなくなっていれば出さない */
    errorOf: (actions: readonly BulkAction<T>[], target: T, rowKey: string) =>
      errors.find(
        (error) =>
          error.rowKey === rowKey &&
          actions.some((action) => action.id === error.actionId && action.rowKeyOf(target) !== null),
      )?.message ?? null,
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
      if (runRef.current) runRef.current.isStopped = true
      setIsStopping(true)
    },
  }
}
