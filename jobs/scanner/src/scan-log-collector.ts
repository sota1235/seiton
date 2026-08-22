import type { ScanLogEntryInput, ScanLogEntryLevel } from '@seiton/db'

/**
 * スキャン中の警告・エラー・主要イベントを scan_log_entries 向けに収集する。
 * 併せて console にも出力する（Cloud Run 側の運用ログとしての役割は従来どおり）。
 * 仕様は docs/spec-scan-logs.md を参照。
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

export function createScanLogCollector(maxEntries: number = MAX_SCAN_LOG_ENTRIES): ScanLogCollector {
  const entries: ScanLogEntryInput[] = []
  let overflowCount = 0
  let hasWarnings = false
  let sequence = 0

  const record = (level: ScanLogEntryLevel, message: string, context?: Record<string, unknown>) => {
    const line = `[scanner] ${message}`
    if (level === 'info') console.log(line)
    else if (level === 'warn') console.warn(line)
    else console.error(line)

    if (level !== 'info') hasWarnings = true

    // 超過分の通知エントリ用に 1 枠残して切り詰める
    if (entries.length >= maxEntries - 1) {
      overflowCount++
      return
    }
    sequence++
    entries.push({
      sequence,
      level,
      message: message.slice(0, 2000),
      ...(context !== undefined ? { context } : {}),
    })
  }

  return {
    info: (message, context) => record('info', message, context),
    warn: (message, context) => record('warn', message, context),
    error: (message, context) => record('error', message, context),
    hasWarnings: () => hasWarnings,
    drain: () => {
      if (overflowCount === 0) return [...entries]
      return [
        ...entries,
        {
          sequence: sequence + 1,
          level: 'warn' as const,
          message: `ほか ${overflowCount} 件のログは記録されませんでした`,
        },
      ]
    },
  }
}
