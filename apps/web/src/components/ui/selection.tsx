'use client'

import { useEffect, useRef } from 'react'

/** 一覧の行の先頭に置く、選択のチェックボックス。`ListRow` の `selection` に渡す */
export function RowCheckbox({
  label,
  checked,
  disabled,
  onChange,
}: {
  /** 対象の名前 */
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    // 行全体のリンクを誤って押さないよう、押せる範囲をチェックボックスより広げる
    <label className="-m-2 flex p-2">
      <input
        type="checkbox"
        aria-label={`${label} を選択`}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-primary"
      />
    </label>
  )
}

export type SelectionBarProps = {
  selectedCount: number
  /** このページで選べる件数 */
  selectableCount: number
  /** 処理中は選び直せないようにする */
  disabled?: boolean
  onToggleAll: (selectAll: boolean) => void
  /** 選んだものへの操作 */
  children?: React.ReactNode
}

/** 一覧の上に置き、まとめて選ぶ操作と、選んだものへの操作を並べる。下へ送っても見えるように残る */
export function SelectionBar({ selectedCount, selectableCount, disabled, onToggleAll, children }: SelectionBarProps) {
  const ref = useRef<HTMLInputElement>(null)
  const isAll = selectableCount > 0 && selectedCount === selectableCount
  const isPartial = selectedCount > 0 && !isAll

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = isPartial
  }, [isPartial])

  return (
    <div
      role="group"
      aria-label="まとめて操作"
      className="sticky top-0 z-20 flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 bg-background px-4 py-2 text-sm"
    >
      <label className="flex items-center gap-3">
        <input
          ref={ref}
          type="checkbox"
          checked={isAll}
          disabled={disabled}
          onChange={() => onToggleAll(!isAll)}
          className="h-4 w-4 accent-primary"
        />
        このページをすべて選択
      </label>
      {selectedCount > 0 && <span className="text-muted-foreground">{selectedCount} 件を選択中</span>}
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
