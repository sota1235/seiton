/**
 * スキャン実行ログ（scan_logs / scan_log_entries）のステータスモデル。
 * scanner（記録側）と web（表示側）で共有する。仕様は docs/spec-scan-logs.md を参照。
 */

export type ScanLogStatus = 'running' | 'success' | 'partial' | 'failed' | 'interrupted'
export type ScanLogTrigger = 'manual' | 'scheduled'
export type ScanLogEntryLevel = 'info' | 'warn' | 'error'

/** これより古い running は異常終了とみなし interrupted として扱う（回収・表示の両方で使用） */
export const SCAN_LOG_RUNNING_TIMEOUT_MS = 60 * 60 * 1000

/**
 * scan_logs.error_message / scan_log_entries.message / integrations.last_error の
 * カラム上限（varchar(2000)）。書き込み前の切り詰めに使う
 */
export const SCAN_LOG_MESSAGE_MAX_LENGTH = 2000

export const SCAN_LOG_STATUS_LABELS: Record<ScanLogStatus, string> = {
  success: '成功',
  partial: '一部失敗',
  failed: '失敗',
  running: '実行中',
  interrupted: '中断',
}

/**
 * 表示用のステータスを解決する。DB 上は running のままでも、開始から
 * SCAN_LOG_RUNNING_TIMEOUT_MS を超えていれば異常終了とみなし「中断」として
 * 表示する（DB の回収処理が走るのは次回スキャン開始時のため）。
 */
export function resolveScanLogDisplayStatus(
  status: string,
  startedAt: string | Date,
  now: number = Date.now(),
): ScanLogStatus {
  if (status === 'running') {
    const elapsed = now - new Date(startedAt).getTime()
    return elapsed > SCAN_LOG_RUNNING_TIMEOUT_MS ? 'interrupted' : 'running'
  }
  if (status === 'success' || status === 'partial' || status === 'failed' || status === 'interrupted') {
    return status
  }
  // 未知のステータスは失敗扱いで表示する（成功に見せない）
  return 'failed'
}
