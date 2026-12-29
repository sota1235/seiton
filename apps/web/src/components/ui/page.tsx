import { cn } from '@/lib/utils'

const WIDTH_CLASS = {
  /** 詳細・設定・行の一覧 */
  default: 'max-w-4xl',
  /** 列の多い表 */
  wide: 'max-w-6xl',
} as const

export type PageProps = {
  width?: keyof typeof WIDTH_CLASS
  className?: string
  children: React.ReactNode
}

/** ページの外枠。余白と最大幅をそろえる */
export function Page({ width = 'default', className, children }: PageProps) {
  return <div className={cn('p-4 sm:p-8', WIDTH_CLASS[width], className)}>{children}</div>
}

export type PageHeaderProps = {
  title: React.ReactNode
  /** 見出しの横に置くバッジ。対応が必要な状態のときだけ渡す */
  badges?: React.ReactNode
  /** 右側に置く操作。primary のボタンは 1 つまで */
  actions?: React.ReactNode
}

/** ページの見出しと、そのページ全体に対する操作 */
export function PageHeader({ title, badges, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 grow basis-64 flex-wrap items-center gap-2">
        <h2 className="min-w-0 text-2xl font-bold [overflow-wrap:anywhere]">{title}</h2>
        {badges}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
