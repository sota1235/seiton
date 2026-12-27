/**
 * タスク種別の単一ソース。
 * API の type パラメータ・タブ定義・counts のキーはすべてここから導出し、
 * 種別追加時の更新漏れ（タブに出ない・バリデーションで弾かれる等）を防ぐ。
 */
export const TASK_TYPES = [
  'unlinked',
  'expired',
  'rotation_due',
  'expiring_soon',
  'note_unattached',
  // spec-inventory-lifecycle.md §5 の要対応（保存しない導出条件）
  'revoke_pending',
  'issuer_dead',
  'issuer_missing',
  'links_all_dead',
  'dead_key_deployed',
  'integration_disconnected',
  'archived_but_present',
] as const

export type TaskType = (typeof TASK_TYPES)[number]

export const TASK_TAB_VALUES = ['all', ...TASK_TYPES] as const
export type TaskTabType = (typeof TASK_TAB_VALUES)[number]
