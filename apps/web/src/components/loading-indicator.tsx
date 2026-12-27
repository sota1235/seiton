import { Loader2 } from 'lucide-react'

export type LoadingIndicatorProps = {
  /** 既定は「読み込み中...」 */
  label?: string
  /** 上下の余白などを上書きする（既定は一覧ページ向けの py-16） */
  className?: string
}

/** 一覧・詳細の読み込み中表示。スピナーと文言を中央に出す */
export function LoadingIndicator({ label = '読み込み中...', className = 'py-16' }: LoadingIndicatorProps) {
  return (
    <div className={`flex items-center justify-center text-muted-foreground ${className}`}>
      <Loader2 className="w-5 h-5 animate-spin mr-2" />
      <span>{label}</span>
    </div>
  )
}
