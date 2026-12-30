export type EmptyStateProps = {
  /** 例: チームが見つかりませんでした。 */
  message: string
  /** 文言の上に置く絵 */
  image?: React.ReactNode
  /** 補足の段落やボタンなど */
  children?: React.ReactNode
  className?: string
}

/** 一覧に表示する項目がないときの表示 */
export function EmptyState({ message, image, children, className = '' }: EmptyStateProps) {
  return (
    <div className={`text-center py-12 text-muted-foreground ${className}`}>
      {image && <div className="mb-4 flex justify-center">{image}</div>}
      <p>{message}</p>
      {children}
    </div>
  )
}
