import NextLink from 'next/link'
import {
  SCAN_LOG_STATUS_LABELS,
  resolveScanLogDisplayStatus,
} from '@/components/scan-log-status-badge'
import { formatDateTime } from '@/lib/utils'

/** 一覧・詳細に表示する最新スキャンの要約（scan_logs から取得する） */
export type LatestScanLogInfo = {
  status: string
  startedAt: string
}

/**
 * 「最終スキャン」の 1 行表示。
 * lastScannedAt は「データが最後に更新された（完走した）スキャン」の日時で、
 * 最新の実行が完走していない場合はその状態を併記する。
 *
 * 日時はブラウザのタイムゾーンで整形するためサーバーと文字列が一致しない。
 * suppressHydrationWarning は直下のテキストにしか効かないため、日時を含む要素それぞれに付ける
 */
export function LastScanStatus({
  integrationId,
  lastScannedAt,
  latestScanLog,
  canViewScanLogs,
}: {
  integrationId: string
  lastScannedAt: string | null
  latestScanLog: LatestScanLogInfo | null
  canViewScanLogs: boolean
}) {
  const className = 'text-xs text-muted-foreground'
  const lastScannedText = lastScannedAt
    ? `最終スキャン: ${formatDateTime(lastScannedAt)}`
    : '未スキャン'

  if (!latestScanLog) {
    return (
      <p className={className} suppressHydrationWarning>
        {lastScannedText}
      </p>
    )
  }

  const display = resolveScanLogDisplayStatus(latestScanLog.status, latestScanLog.startedAt)
  const scanLogsHref = `/integrations/${integrationId}/scan-logs`

  // 最新の実行が完走している場合、lastScannedAt はその実行を指すため 1 行にまとめる。
  // 成功なら日時だけを出す。
  // 一部失敗のときは admin をスキャン履歴（原因の確認先）へ誘導する
  if (display === 'success' || display === 'partial') {
    const status = display === 'partial' ? `（${SCAN_LOG_STATUS_LABELS[display]}）` : ''
    const text = `最終スキャン: ${formatDateTime(latestScanLog.startedAt)}${status}`
    if (canViewScanLogs && display === 'partial') {
      return (
        <NextLink href={scanLogsHref} className="text-xs text-warning hover:underline" suppressHydrationWarning>
          {text}
        </NextLink>
      )
    }
    return (
      <p className={className} suppressHydrationWarning>
        {text}
      </p>
    )
  }

  // 失敗・実行中・中断: データの鮮度（最終スキャン）を残したまま最新の実行の状態を併記する
  const attemptText = `最新の実行: ${formatDateTime(latestScanLog.startedAt)}（${SCAN_LOG_STATUS_LABELS[display]}）`
  return (
    <p className={`${className} flex flex-wrap gap-x-3`}>
      <span suppressHydrationWarning>{lastScannedText}</span>
      {canViewScanLogs && display === 'failed' ? (
        <NextLink href={scanLogsHref} className="text-danger hover:underline" suppressHydrationWarning>
          {attemptText}
        </NextLink>
      ) : (
        <span className={display === 'failed' ? 'text-danger' : ''} suppressHydrationWarning>{attemptText}</span>
      )}
    </p>
  )
}
