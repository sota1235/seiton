/** 件数の上限で一覧が途中で切れているときの案内。表示している件数と、残りにたどり着く方法を伝える */
export function ListLimitNotice({ count, className = '' }: { count: number; className?: string }) {
  return (
    <p role="status" className={`text-sm text-muted-foreground ${className}`}>
      新しい順に {count.toLocaleString('ja-JP')} 件まで表示しています。見つからないときは、検索や絞り込みを使ってください。
    </p>
  )
}
