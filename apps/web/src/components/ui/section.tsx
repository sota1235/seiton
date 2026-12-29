import { cn } from '@/lib/utils'

export type SectionProps = Omit<React.ComponentProps<'section'>, 'title'> & {
  title: React.ReactNode
  /** 見出しの右に置く、このセクションに対する操作 */
  actions?: React.ReactNode
}

/** 詳細ページの 1 まとまり。枠はここで付けるので、中に枠付きの要素を重ねない */
export function Section({ title, actions, className, children, ...props }: SectionProps) {
  return (
    <section className={cn('rounded-lg border bg-background p-5', className)} {...props}>
      <div className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

/** 見出しに添える件数 */
export function SectionCount({ count }: { count: number }) {
  return <span className="ml-1.5 text-xs font-normal text-muted-foreground">({count})</span>
}
