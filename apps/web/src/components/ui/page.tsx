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
  /** 右側に置く操作。primary のボタンは 1 つまで */
  actions?: React.ReactNode
}

/** ページの見出しと、そのページ全体に対する操作 */
export function PageHeader({ title, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h2 className="min-w-0 break-words text-2xl font-bold">{title}</h2>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
