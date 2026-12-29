import NextLink from 'next/link'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export type ListProps = React.ComponentProps<'ul'> & {
  /** Section の中に置く。枠を重ねず、Section の端から端まで行を広げる */
  inSection?: boolean
}

/** 行の一覧の外枠。中には ListRow を並べる */
export function List({ inSection = false, className, ...props }: ListProps) {
  return (
    <ul
      className={cn(
        'divide-y bg-background',
        inSection ? '-mx-5 -mb-5 rounded-b-lg border-t [&>li]:rounded-t-none [&>li]:px-5' : 'rounded-lg border',
        className,
      )}
      {...props}
    />
  )
}

export type ListRowProps = Omit<React.ComponentProps<'li'>, 'title'> & {
  /** 行全体をこのページへのリンクにする */
  href: string
  /** 対象の名前。利用者が見分けるときに最初に読むもの */
  title: React.ReactNode
  /** 名前の横に置くバッジ。対応が必要な状態のときだけ渡す */
  badge?: React.ReactNode
  /** 名前の下の補足（種別・所属など） */
  description?: React.ReactNode
  /** 何をすればよいかの案内。省略せずに折り返す */
  guidance?: React.ReactNode
  icon?: React.ReactNode
  /** 行の先頭に置く選択のチェックボックス（`RowCheckbox`）。選べない行では null を渡し、名前の位置をそろえる */
  selection?: React.ReactNode
  /** 右側に置く情報（日時など） */
  meta?: React.ReactNode
  /** 右側に置く、行ごとの操作 */
  actions?: React.ReactNode
}

/** 1 件を 1 行で示す。行全体が詳細へのリンクで、selection と actions だけは個別に押せる */
export function ListRow({
  href,
  title,
  badge,
  description,
  guidance,
  icon,
  selection,
  meta,
  actions,
  className,
  children,
  ...props
}: ListRowProps) {
  return (
    <li
      className={cn(
        'relative px-4 py-3 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50',
        'has-[a:focus-visible]:outline has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-primary',
        className,
      )}
      {...props}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {selection !== undefined && <div className="relative z-10 w-4 shrink-0">{selection}</div>}
        {/* after: で行全体を覆う。selection と actions は z-10 でその上に出す */}
        <NextLink
          href={href}
          className="flex min-w-0 grow basis-64 items-center gap-3 outline-none after:absolute after:inset-0 after:content-['']"
        >
          {icon}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{title}</p>
              {badge}
            </div>
            {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
            {guidance && <p className="mt-1 text-xs text-muted-foreground">{guidance}</p>}
          </div>
        </NextLink>
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {meta && (
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {meta}
            </div>
          )}
          {actions && <div className="relative z-10 flex items-center gap-2">{actions}</div>}
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </div>
      </div>
      {children}
    </li>
  )
}
