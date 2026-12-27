import { cn } from '@/lib/utils'

const TONE_CLASS = {
  /** 状態の良し悪しを含まない分類 */
  neutral: 'border-border bg-muted text-muted-foreground',
  /** 進行中 */
  info: 'border-info-border bg-info-subtle text-info',
  success: 'border-success-border bg-success-subtle text-success',
  /** 対応が必要 */
  warning: 'border-warning-border bg-warning-subtle text-warning',
  /** 失敗・期限切れなど、すぐに対応が必要 */
  danger: 'border-danger-border bg-danger-subtle text-danger',
} as const

export type BadgeTone = keyof typeof TONE_CLASS

export type BadgeProps = React.ComponentProps<'span'> & {
  tone?: BadgeTone
  icon?: React.ReactNode
}

/** 状態や分類を示す短いラベル。普段と違うことを知らせるために使い、正常な状態には付けない */
export function Badge({ tone = 'neutral', icon, className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium [&>svg]:h-3 [&>svg]:w-3',
        TONE_CLASS[tone],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </span>
  )
}
