import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

const VARIANT_CLASS = {
  /** その画面・ダイアログで一番してほしい操作。1 か所に 1 つまで */
  primary: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/85',
  /** それ以外の操作 */
  secondary: 'border-border bg-background text-muted-foreground hover:bg-muted',
  /** 削除・切断など取り消せない操作の入口 */
  danger: 'border-danger-border bg-background text-danger hover:bg-danger-subtle',
  /** 確認ダイアログで、取り消せない操作を実行するボタン */
  dangerSolid: 'border-transparent bg-danger text-danger-foreground hover:bg-danger/90',
  /** 枠を付けると目立ちすぎる補助的な操作 */
  ghost: 'border-transparent text-muted-foreground hover:bg-muted',
} as const

const SIZE_CLASS = {
  /** 一覧の行やセクションの見出しの中 */
  sm: 'h-8 px-3 text-xs',
  /** ページの見出し・フォーム */
  md: 'h-9 px-4 text-sm',
} as const

const FOCUS_CLASS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

export type ButtonStyleProps = {
  variant?: keyof typeof VARIANT_CLASS
  size?: keyof typeof SIZE_CLASS
  className?: string
}

/** ボタンの見た目だけを使う。ページ遷移を `<Link>` で書くときに渡す */
export function buttonClass({ variant = 'secondary', size = 'md', className }: ButtonStyleProps = {}) {
  return cn(
    'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border font-medium transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50',
    FOCUS_CLASS,
    VARIANT_CLASS[variant],
    SIZE_CLASS[size],
    className,
  )
}

export type ButtonProps = ButtonStyleProps &
  React.ComponentProps<'button'> & {
    /** ラベルの前に置くアイコン。大きさはボタンに合わせる */
    icon?: React.ReactNode
    /** 処理中。押せなくし、アイコンの位置にスピナーを出す */
    busy?: boolean
    /** 処理中のラベル（例: 作成中...）。省略すると通常のラベルのまま */
    busyLabel?: React.ReactNode
  }

/** 文字のあるボタン。フォームの送信に使うときは `type="submit"` を指定する */
export function Button({
  variant,
  size,
  className,
  icon,
  busy = false,
  busyLabel,
  disabled,
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass({ variant, size, className: cn('[&>svg]:h-4 [&>svg]:w-4', className) })}
      {...props}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : icon}
      {busy ? (busyLabel ?? children) : children}
    </button>
  )
}

export type IconButtonProps = Omit<React.ComponentProps<'button'>, 'aria-label' | 'children'> & {
  /** 読み上げとツールチップに使う操作の名前（例: 閉じる） */
  label: string
  icon: React.ReactNode
}

/** アイコンだけのボタン。意味が広く通じるもの（閉じる・削除など）に限る */
export function IconButton({ label, icon, type = 'button', className, ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
        'disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:h-4 [&>svg]:w-4',
        FOCUS_CLASS,
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  )
}
