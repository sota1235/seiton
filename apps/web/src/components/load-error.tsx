import { RotateCw } from 'lucide-react'

export type LoadErrorProps = {
  onRetry: () => void
  /** 既定は「読み込みに失敗しました。」 */
  message?: string
  className?: string
}

/** 一覧・詳細を取得できなかったときの表示。項目がない場合（EmptyState）と区別し、その場でやり直せるようにする */
export function LoadError({ onRetry, message = '読み込みに失敗しました。', className = 'py-16' }: LoadErrorProps) {
  return (
    <div role="alert" className={`flex flex-col items-center gap-3 text-sm text-gray-700 ${className}`}>
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="flex items-center gap-1.5 px-4 py-2 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
      >
        <RotateCw className="w-4 h-4" />
        再読み込み
      </button>
    </div>
  )
}
