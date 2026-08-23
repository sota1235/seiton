/** スキャン履歴テーブルの表示用フォーマッタ */

export type ScanLogTriggerInfo = {
  trigger: string | null
  triggeredByName: string | null
}

export function formatDuration(startedAt: string, finishedAt: string | null): string {
  if (!finishedAt) return '-'
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime()
  if (ms < 0) return '-'
  const totalSeconds = Math.round(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`
}

export function formatTrigger(item: ScanLogTriggerInfo): string {
  if (item.trigger === 'manual') {
    return item.triggeredByName ? `手動（${item.triggeredByName}）` : '手動'
  }
  if (item.trigger === 'scheduled') return 'スケジュール'
  return '-'
}
