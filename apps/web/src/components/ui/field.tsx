import { useId } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { cn } from '@/lib/utils'

const CONTROL_CLASS = cn(
  'w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
  'disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-[invalid=true]:border-danger',
)

export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return <input className={cn(CONTROL_CLASS, 'h-9', className)} {...props} />
}

/** 一覧の検索欄。`aria-label` か `placeholder` で、何で検索するかを示す */
export function SearchInput({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <div className={cn('relative', className)}>
      <Search
        className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input type="text" className="pl-9" {...props} />
    </div>
  )
}

/** 選択欄。ブラウザ標準の記号は枠の右端に詰まるため、消して自前で置く。`className` は外枠に付き、幅の指定に使う */
export function Select({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <div className={cn('relative w-full', className)}>
      <select className={cn(CONTROL_CLASS, 'peer h-9 appearance-none truncate pr-9')} {...props} />
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground peer-disabled:opacity-50"
        aria-hidden="true"
      />
    </div>
  )
}

export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea className={cn(CONTROL_CLASS, 'resize-y py-2', className)} {...props} />
}

export type FieldProps = {
  /** 入力欄の id。ラベルと結び付ける */
  htmlFor: string
  label: string
  required?: boolean
  /** 入力に迷う項目だけに付ける補足。入力欄の `aria-describedby` には `${htmlFor}-hint` を渡す */
  hint?: React.ReactNode
  /** この項目の入力の誤り。入力欄には `aria-invalid` と、`aria-describedby` に `${htmlFor}-error` を渡す */
  error?: string | null
  className?: string
  children: React.ReactNode
}

/** ラベル・入力欄・補足・エラーの組 */
export function Field({ htmlFor, label, required = false, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium">
        {label}
        {required && <span className="ml-1 text-danger">*</span>}
      </label>
      {children}
      {hint && (
        <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export type TextFieldProps = Omit<React.ComponentProps<'input'>, 'id'> & Pick<FieldProps, 'label' | 'hint'>

/** ラベルと補足の付いた 1 行の入力欄。id は自動で付くので、同じ画面にいくつ置いてもよい */
export function TextField({ label, hint, required, type = 'text', ...props }: TextFieldProps) {
  const id = useId()
  return (
    <Field htmlFor={id} label={label} required={required} hint={hint}>
      <Input id={id} type={type} required={required} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
    </Field>
  )
}
