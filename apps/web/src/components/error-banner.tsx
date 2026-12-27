export type ErrorBannerProps = {
  message: string
  className?: string
}

/** フォームやダイアログ内に出す、操作失敗の理由。サーバーが返したメッセージをそのまま表示する */
export function ErrorBanner({ message, className = '' }: ErrorBannerProps) {
  return (
    <div role="alert" className={`text-sm text-danger bg-danger-subtle border border-danger-border rounded-md px-3 py-2 ${className}`}>
      {message}
    </div>
  )
}
