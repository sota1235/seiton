import type { SyncPreviewResult } from '@seiton/shared'

/**
 * 同期できるものが何もないか。
 * 重複疑いは初期状態で選択されていないが、選べば同期できるため「何もない」に含めない
 */
export function isUpToDate(preview: SyncPreviewResult): boolean {
  return preview.disappeared.length === 0 && preview.items.every((item) => item.disposition === 'unchanged')
}
