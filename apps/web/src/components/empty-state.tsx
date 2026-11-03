export type EmptyStateProps = {
  /** 例: チームが見つかりませんでした。 */
  message: string
  /** 補足の段落やボタンなど */
  children?: React.ReactNode
  className?: string
}

/** 一覧に表示する項目がないときの表示 */
export function EmptyState({ message, children, className = '' }: EmptyStateProps) {
  return (
    <div className={`text-center py-12 text-muted-foreground ${className}`}>
      <p>{message}</p>
      {children}
    </div>
  )
}
