export const NOTE_CATEGORY_OPTIONS = [
  { value: 'system', label: 'システム' },
  { value: 'project', label: 'プロジェクト' },
  { value: 'team', label: 'チーム' },
  { value: 'audit', label: '監査' },
  { value: 'other', label: 'その他' },
] as const

export const SENSITIVITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
] as const

/** 機密レベルの表示名。選択肢にない値はそのまま返す */
export function sensitivityLabel(value: string): string {
  return SENSITIVITY_OPTIONS.find((option) => option.value === value)?.label ?? value
}

/** ノートのカテゴリの表示名。選択肢にない値はそのまま返す */
export function noteCategoryLabel(value: string): string {
  return NOTE_CATEGORY_OPTIONS.find((option) => option.value === value)?.label ?? value
}
