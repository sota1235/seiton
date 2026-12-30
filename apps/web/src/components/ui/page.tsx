import { cn } from '@/lib/utils'

export type PageProps = {
  className?: string
  children: React.ReactNode
}

/** ページの外枠。移動しても右端がずれないよう、余白と最大幅を全ページでそろえる */
export function Page({ className, children }: PageProps) {
  return <div className={cn('max-w-7xl p-4 sm:p-8', className)}>{children}</div>
}

export type PageHeaderProps = {
  title: React.ReactNode
  /** 見出しの左に置く 56px の絵。後から出し入れするときは、出さない間も false を渡すと下の内容が動かない */
  image?: React.ReactNode
  /** 見出しの横に置くバッジ。対応が必要な状態のときだけ渡す */
  badges?: React.ReactNode
  /** 右側に置く操作。primary のボタンは 1 つまで */
  actions?: React.ReactNode
}

/** ページの見出しと、そのページ全体に対する操作 */
export function PageHeader({ title, image, badges, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div
        className={cn(
          'flex min-w-0 grow basis-64 flex-wrap items-center gap-2',
          // 操作が下に折り返す幅では絵の高さを確保する。広い幅では、絵の側で上下の余白にはみ出させる
          image !== undefined && 'min-h-14 sm:min-h-0',
        )}
      >
        {image}
        <h2 className="min-w-0 text-2xl font-bold [overflow-wrap:anywhere]">{title}</h2>
        {badges}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
