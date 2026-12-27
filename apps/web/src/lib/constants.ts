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
