import { cn } from '@/lib/utils'

/** 詳細ページで、項目名と値を 2 列に並べる */
export function DescriptionList({ className, ...props }: React.ComponentProps<'dl'>) {
  return <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2', className)} {...props} />
}

export type DescriptionItemProps = {
  term: string
  /** 長い値を 2 列分の幅で出す */
  wide?: boolean
  className?: string
  /** 値。未設定（null・undefined・空文字）なら「—」を出す */
  children?: React.ReactNode
}

export function DescriptionItem({ term, wide = false, className, children }: DescriptionItemProps) {
  const empty = children === null || children === undefined || children === ''
  return (
    <div className={cn('min-w-0', wide && 'sm:col-span-2')}>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className={cn('mt-0.5 [overflow-wrap:anywhere]', empty && 'text-muted-foreground', className)}>
        {empty ? '—' : children}
      </dd>
    </div>
  )
}
