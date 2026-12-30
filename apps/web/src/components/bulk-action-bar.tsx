'use client'

import { ErrorBanner } from '@/components/error-banner'
import { Button } from '@/components/ui/button'
import { SelectionBar } from '@/components/ui/selection'
import { applicableTargets, type BulkAction } from '@/lib/bulk-action'

export type BulkActionBarProps<T> = {
  /** このページで選べるもの */
  targets: readonly T[]
  selected: readonly T[]
  actions: readonly BulkAction<T>[]
  progress: { label: string; finished: number; total: number } | null
  isStopping: boolean
  /** 行からの操作を処理している間は、まとめて始められないようにする */
  isBusy: boolean
  summaryError: string | null
  onToggleAll: (selectAll: boolean) => void
  onRun: (action: BulkAction<T>, selected: readonly T[]) => void
  onStop: () => void
}

/** 選んだものへの操作を並べ、実行中は進み具合に切り替える。操作ごとに、対象になる件数をボタンに出す */
export function BulkActionBar<T>({
  targets,
  selected,
  actions,
  progress,
  isStopping,
  isBusy,
  summaryError,
  onToggleAll,
  onRun,
  onStop,
}: BulkActionBarProps<T>) {
  const available = actions
    .map((action) => ({ action, count: applicableTargets(action, selected).length }))
    .filter(({ count }) => count > 0)

  return (
    <>
      <SelectionBar
        selectedCount={selected.length}
        selectableCount={targets.length}
        disabled={progress !== null}
        onToggleAll={onToggleAll}
      >
        {progress ? (
          <>
            <span role="status" className="text-muted-foreground">
              {progress.label} {progress.finished} / {progress.total}
            </span>
            <Button size="sm" busy={isStopping} busyLabel="中止しています..." onClick={onStop}>
              中止する
            </Button>
          </>
        ) : available.length > 0 ? (
          available.map(({ action, count }, index) => (
            <Button
              key={action.id}
              size="sm"
              disabled={isBusy}
              variant={index === 0 ? 'primary' : 'secondary'}
              onClick={() => onRun(action, selected)}
            >
              {action.label(count)}
            </Button>
          ))
        ) : (
          selected.length > 0 && <span className="text-muted-foreground">選んだ行にできる操作はありません</span>
        )}
      </SelectionBar>
      {summaryError && <ErrorBanner message={summaryError} className="mb-3" />}
    </>
  )
}
