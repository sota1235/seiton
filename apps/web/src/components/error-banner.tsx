export type ErrorBannerProps = {
  message: string
  className?: string
}

/** フォームやダイアログ内に出す、操作失敗の理由。サーバーが返したメッセージをそのまま表示する */
export function ErrorBanner({ message, className = '' }: ErrorBannerProps) {
  return (
    <div className={`text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2 ${className}`}>
      {message}
    </div>
  )
}
