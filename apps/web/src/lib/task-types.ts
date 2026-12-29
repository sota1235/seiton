/**
 * タスク種別の単一ソース。
 * API の type パラメータ・タブ定義・counts のキーはすべてここから導出し、
 * 種別追加時の更新漏れ（タブに出ない・バリデーションで弾かれる等）を防ぐ。
 */
export const TASK_TYPES = [
  // spec-leak-matching.md §4。すぐに対応が必要なため先頭に置く
  'leaked',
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

/** タスク種別の表示名。Task のタブ・行のバッジ・外部の Issue の本文で同じ文言を使う */
export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  leaked: '漏洩',
  unlinked: '未紐付け',
  rotation_due: 'ローテーション',
  expired: '有効期限切れ',
  expiring_soon: '期限が近い',
  note_unattached: 'Note未紐付け',
  revoke_pending: '廃止予定',
  issuer_dead: '発行元で失効',
  issuer_missing: '発行元で未確認',
  links_all_dead: '設置先が全滅',
  dead_key_deployed: '失効鍵が残存',
  integration_disconnected: '切断済み連携由来',
  archived_but_present: 'アーカイブ後も存在',
}
