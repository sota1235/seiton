import type { ScanLogEntryInput, ScanLogEntryLevel } from '@seiton/db'

/**
 * スキャン中の警告・エラー・主要イベントを scan_log_entries 向けに収集する。
 * 併せて console にも出力する（Cloud Run 側の運用ログとしての役割は従来どおり）。
 * 仕様は docs/specs/spec-scan-logs.md を参照。
 */
export interface ScanLogCollector {
  info(message: string, context?: Record<string, unknown>): void
  warn(message: string, context?: Record<string, unknown>): void
  error(message: string, context?: Record<string, unknown>): void
  /** warn / error が 1 件でも記録されたか（完走時の partial 判定に使う） */
  hasWarnings(): boolean
  /** sequence 採番済み・上限で切り詰め済みの entries を返す */
  drain(): ScanLogEntryInput[]
}

/** 1 スキャンあたりの entries 上限。超過分は件数だけ記録して切り詰める */
export const MAX_SCAN_LOG_ENTRIES = 200

/** 上限到達後も失敗原因（error）を失わないよう退避しておく件数の上限 */
const MAX_OVERFLOW_ERRORS = 5

export function createScanLogCollector(maxEntries: number = MAX_SCAN_LOG_ENTRIES): ScanLogCollector {
  const entries: ScanLogEntryInput[] = []
  const overflowErrors: ScanLogEntryInput[] = []
  let overflowCount = 0
  let hasWarnings = false
  let sequence = 0

  const record = (level: ScanLogEntryLevel, message: string, context?: Record<string, unknown>) => {
    const line = `[scanner] ${message}`
    if (level === 'info') console.log(line)
    else if (level === 'warn') console.warn(line)
    else console.error(line)

    if (level !== 'info') hasWarnings = true

    sequence++
    const entry: ScanLogEntryInput = {
      sequence,
      level,
      message,
      ...(context !== undefined ? { context } : {}),
    }

    if (entries.length < maxEntries) {
      entries.push(entry)
      return
    }
    // 上限到達後: error は失敗原因の記録として退避し、それ以外は件数のみ数える
    if (level === 'error' && overflowErrors.length < MAX_OVERFLOW_ERRORS) {
      overflowErrors.push(entry)
      return
    }
    overflowCount++
  }

  return {
    info: (message, context) => record('info', message, context),
    warn: (message, context) => record('warn', message, context),
    error: (message, context) => record('error', message, context),
    hasWarnings: () => hasWarnings,
    drain: () => {
      if (overflowCount === 0 && overflowErrors.length === 0) return [...entries]

      // 退避した error と超過通知エントリを上限内に収めるため、末尾の通常エントリを削る。
      // 通知は記録の切り詰めを伝えるメタ情報であり、スキャン自体の警告ではないため info にする
      const keepCount = Math.max(0, maxEntries - overflowErrors.length - 1)
      const kept = entries.slice(0, keepCount)
      const droppedCount = sequence - kept.length - overflowErrors.length
      return [
        ...kept,
        ...overflowErrors,
        {
          sequence: sequence + 1,
          level: 'info' as const,
          message: `ほか ${droppedCount} 件のログは記録されませんでした`,
        },
      ]
    },
  }
}
