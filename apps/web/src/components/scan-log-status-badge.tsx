import {
  SCAN_LOG_STATUS_LABELS,
  resolveScanLogDisplayStatus,
} from '@seiton/shared'
import type { ScanLogStatus } from '@seiton/shared'
import { Badge, type BadgeTone } from './ui/badge'

export { SCAN_LOG_STATUS_LABELS, resolveScanLogDisplayStatus }

const BADGE_TONES: Record<ScanLogStatus, BadgeTone> = {
  success: 'success',
  partial: 'warning',
  failed: 'danger',
  queued: 'info',
  running: 'info',
  interrupted: 'neutral',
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
    <Badge tone={BADGE_TONES[display]} suppressHydrationWarning>
      {prefix}
      {SCAN_LOG_STATUS_LABELS[display]}
    </Badge>
  )
}
