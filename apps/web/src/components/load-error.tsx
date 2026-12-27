import { RotateCw } from 'lucide-react'
import { Button } from './ui/button'

export type LoadErrorProps = {
  onRetry: () => void
  /** 既定は「読み込みに失敗しました。」 */
  message?: string
  className?: string
}

/** 一覧・詳細を取得できなかったときの表示。項目がない場合（EmptyState）と区別し、その場でやり直せるようにする */
export function LoadError({ onRetry, message = '読み込みに失敗しました。', className = 'py-16' }: LoadErrorProps) {
  return (
    <div role="alert" className={`flex flex-col items-center gap-3 text-sm ${className}`}>
      <p>{message}</p>
      <Button icon={<RotateCw />} onClick={onRetry}>
        再読み込み
      </Button>
    </div>
  )
}
