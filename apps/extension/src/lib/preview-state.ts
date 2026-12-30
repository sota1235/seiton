import type { SyncPreviewResult } from '@seiton/shared'

/** まだ同期していないキーが含まれるか。詳細ページは同期済みのキーの更新にだけ使う */
export function hasUnsynced(preview: SyncPreviewResult): boolean {
  return preview.items.some((item) => item.disposition === 'create' || item.disposition === 'possible_duplicate')
}

/**
 * 同期できるものが何もないか。
 * 重複疑いは初期状態で選択されていないが、選べば同期できるため「何もない」に含めない
 */
export function isUpToDate(preview: SyncPreviewResult): boolean {
  return preview.disappeared.length === 0 && preview.items.every((item) => item.disposition === 'unchanged')
}
