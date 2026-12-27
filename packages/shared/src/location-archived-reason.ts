/**
 * スキャナが Location をアーカイブした理由（identity_locations.archived_reason）。
 * 通常のアーカイブ（一覧から消えた・手動）では null のままにし、案内を変える必要があるものだけを定義する
 *
 * - api_disabled: 設置先の API が無効化された。中のシークレットは残っている可能性がある
 */
export const LOCATION_ARCHIVED_REASONS = {
  API_DISABLED: 'api_disabled',
} as const

export type LocationArchivedReason =
  (typeof LOCATION_ARCHIVED_REASONS)[keyof typeof LOCATION_ARCHIVED_REASONS]
