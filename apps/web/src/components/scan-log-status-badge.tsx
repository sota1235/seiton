import {
  SCAN_LOG_STATUS_LABELS,
  resolveScanLogDisplayStatus,
} from '@seiton/shared'
import type { ScanLogStatus } from '@seiton/shared'

export { SCAN_LOG_STATUS_LABELS, resolveScanLogDisplayStatus }

const BADGE_STYLES: Record<ScanLogStatus, string> = {
  success: 'bg-green-50 text-green-700 border-green-200',
  partial: 'bg-amber-50 text-amber-700 border-amber-200',
  failed: 'bg-red-50 text-red-600 border-red-200',
  queued: 'bg-blue-50 text-blue-600 border-blue-200',
  running: 'bg-blue-50 text-blue-600 border-blue-200',
  interrupted: 'bg-gray-100 text-gray-600 border-gray-200',
}

export function ScanLogStatusBadge({
  status,
  startedAt,
  prefix = '',
}: {
  status: string
  startedAt: string | Date
  /** スキャンの状態だと文脈から分からない場所で、ラベルの前に付ける語 */
  prefix?: string
}) {
  const display = resolveScanLogDisplayStatus(status, startedAt)
  return (
    // running の経過時間判定がサーバーとブラウザで揺れうるためハイドレーション警告を抑制する
    <span
      suppressHydrationWarning
      className={`inline-block px-2 py-0.5 text-xs whitespace-nowrap rounded-full border ${BADGE_STYLES[display]}`}
    >
      {prefix}
      {SCAN_LOG_STATUS_LABELS[display]}
    </span>
  )
}
