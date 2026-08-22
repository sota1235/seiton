export type ScanLogDisplayStatus = 'success' | 'partial' | 'failed' | 'running' | 'interrupted'

// scan-log-service の SCAN_LOG_RUNNING_TIMEOUT_MS と同じ値。
// クライアントコンポーネントから @seiton/db（DB 接続を含む）を import できないため定数を重複させている
const RUNNING_TIMEOUT_MS = 60 * 60 * 1000

export const SCAN_LOG_STATUS_LABELS: Record<ScanLogDisplayStatus, string> = {
  success: '成功',
  partial: '一部失敗',
  failed: '失敗',
  running: '実行中',
  interrupted: '中断',
}

/**
 * 表示用のステータスを解決する。DB 上は running のままでも、開始から
 * 1 時間を超えていれば異常終了とみなし「中断」として表示する
 * （回収処理が走るのは次回スキャン開始時のため）。
 */
export function resolveScanLogDisplayStatus(
  status: string,
  startedAt: string | Date,
): ScanLogDisplayStatus {
  if (status === 'running') {
    const elapsed = Date.now() - new Date(startedAt).getTime()
    return elapsed > RUNNING_TIMEOUT_MS ? 'interrupted' : 'running'
  }
  if (status === 'success' || status === 'partial' || status === 'failed' || status === 'interrupted') {
    return status
  }
  // 未知のステータスは失敗扱いで表示する（成功に見せない）
  return 'failed'
}

const BADGE_STYLES: Record<ScanLogDisplayStatus, string> = {
  success: 'bg-green-50 text-green-700 border-green-200',
  partial: 'bg-amber-50 text-amber-700 border-amber-200',
  failed: 'bg-red-50 text-red-600 border-red-200',
  running: 'bg-blue-50 text-blue-600 border-blue-200',
  interrupted: 'bg-gray-100 text-gray-600 border-gray-200',
}

export function ScanLogStatusBadge({
  status,
  startedAt,
}: {
  status: string
  startedAt: string | Date
}) {
  const display = resolveScanLogDisplayStatus(status, startedAt)
  return (
    <span
      className={`inline-block px-2 py-0.5 text-xs whitespace-nowrap rounded-full border ${BADGE_STYLES[display]}`}
    >
      {SCAN_LOG_STATUS_LABELS[display]}
    </span>
  )
}
