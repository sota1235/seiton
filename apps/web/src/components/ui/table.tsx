'use client'

import NextLink from 'next/link'
import { cn } from '@/lib/utils'

/** 列をそろえて比べる一覧。狭い画面では横にスクロールするので、大事な列ほど左に置く */
export function Table({ className, children, ...props }: React.ComponentProps<'table'>) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-background">
      <table className={cn('w-full min-w-[800px] text-sm', className)} {...props}>
        {children}
      </table>
    </div>
  )
}

export function TableHead({ className, children, ...props }: React.ComponentProps<'thead'>) {
  return (
    <thead className={cn('border-b bg-muted', className)} {...props}>
      <tr>{children}</tr>
    </thead>
  )
}

export function Th({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      scope="col"
      className={cn('whitespace-nowrap px-4 py-3 text-left font-medium text-muted-foreground', className)}
      {...props}
    />
  )
}

export function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody className={cn('divide-y', className)} {...props} />
}

export function Td({ className, ...props }: React.ComponentProps<'td'>) {
  return <td className={cn('px-4 py-3 text-muted-foreground', className)} {...props} />
}

const ROW_LINK_SELECTOR = 'a[data-row-link]'

/**
 * 表の 1 行。中に RowLink を置くと、行のどこを押してもそのリンクを開く。
 * `<tr>` を基準にしたリンクの拡大はブラウザによって効かないため、クリックをリンクに渡している
 */
export function TableRow({ className, onClick, ...props }: React.ComponentProps<'tr'>) {
  // 中ボタンのクリックは click にならない。リンクと同じように新しいタブで開く
  function handleAuxClick(event: React.MouseEvent<HTMLTableRowElement>) {
    if (event.button !== 1 || (event.target as Element).closest('a, button, input, select, label')) return
    const link = event.currentTarget.querySelector<HTMLAnchorElement>(ROW_LINK_SELECTOR)
    if (link) window.open(link.href, '_blank', 'noopener')
  }

  function handleClick(event: React.MouseEvent<HTMLTableRowElement>) {
    onClick?.(event)
    // 行の中のリンクやボタンは、それ自身の動きに任せる
    if (event.defaultPrevented || (event.target as Element).closest('a, button, input, select, label')) return
    // 識別子などをコピーするために文字を選んだときは、移動しない
    if (window.getSelection()?.toString()) return
    event.currentTarget.querySelector(ROW_LINK_SELECTOR)?.dispatchEvent(
      // Ctrl / Cmd を押しながらのクリックは、リンクと同じように新しいタブで開く
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
      }),
    )
  }

  return (
    <tr
      onClick={handleClick}
      onAuxClick={handleAuxClick}
      className={cn('transition-colors hover:bg-muted/50 has-[a[data-row-link]]:cursor-pointer', className)}
      {...props}
    />
  )
}

/** 行が表すものの詳細へのリンク。1 行に 1 つ、名前の列に置く */
export function RowLink({ className, ...props }: React.ComponentProps<typeof NextLink>) {
  return (
    <NextLink
      data-row-link=""
      className={cn(
        'font-medium [overflow-wrap:anywhere] text-foreground hover:underline',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        className,
      )}
      {...props}
    />
  )
}
