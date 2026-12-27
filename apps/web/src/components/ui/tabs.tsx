'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

const TAB_LIST_CLASS = 'flex gap-1 overflow-x-auto border-b'

/** タブの見た目だけを使う。タブごとにページが分かれるときに `<Link>` へ渡す */
export function tabClass(active: boolean) {
  return cn(
    'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
    'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
    active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
  )
}

/** ページが分かれるタブの外枠。中に `tabClass` を付けた `<Link>` を並べる */
export function TabNav({ className, ...props }: React.ComponentProps<'nav'>) {
  return <nav className={cn(TAB_LIST_CLASS, className)} {...props} />
}

export type TabsProps<T extends string> = {
  /** 何を切り替えるか。読み上げに使う */
  label: string
  value: T
  onChange: (value: T) => void
  tabs: readonly { value: T; label: string; /** 該当する件数 */ count?: number }[]
  className?: string
}

/** 同じページの中で表示する一覧を切り替える。選んだタブは呼び出し側で URL に残す */
export function Tabs<T extends string>({ label, value, onChange, tabs, className }: TabsProps<T>) {
  const listRef = useRef<HTMLDivElement>(null)
  const tabCount = tabs.length

  // 横にあふれるとき、選んでいるタブが隠れないようにする。
  // scrollIntoView はページごと縦に動かすことがあるため、横だけを動かす
  useEffect(() => {
    const list = listRef.current
    const active = list?.querySelector('[aria-pressed="true"]')
    if (!list || !active) return
    const listRect = list.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    if (activeRect.left < listRect.left) list.scrollLeft -= listRect.left - activeRect.left
    else if (activeRect.right > listRect.right) list.scrollLeft += activeRect.right - listRect.right
  }, [value, tabCount])

  return (
    <div ref={listRef} role="group" aria-label={label} className={cn(TAB_LIST_CLASS, className)}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          aria-pressed={tab.value === value}
          onClick={() => onChange(tab.value)}
          className={tabClass(tab.value === value)}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
